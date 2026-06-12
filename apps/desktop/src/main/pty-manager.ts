import pty from 'node-pty';
import path from 'path';
import { execFileSync } from 'child_process';
import type { IPty } from 'node-pty';
import type { FileSystemItem } from '@ponte/shared';

function stripAnsi(str: string): string {
  return str
    .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '') // CSI sequences
    .replace(/\x1b\][^\x07]*\x07/g, '')     // OSC sequences
    .replace(/\r/g, '');
}

// Terminal text editors to try, in order of preference. vi ships with every
// Linux/macOS system. Windows has neither by default — detection returns
// null and the mobile client is told no editor is available. nano is
// deliberately excluded: the mobile toolbar sends vi/vim modal commands
// (Esc, :wq, dd) which nano would interpret as literal text input.
const EDITOR_CANDIDATES = ['vim', 'vi'];

function commandExists(cmd: string): boolean {
  try {
    if (process.platform === 'win32') {
      execFileSync('where', [cmd], { stdio: 'ignore' });
    } else {
      execFileSync('which', [cmd], { stdio: 'ignore' });
    }
    return true;
  } catch {
    return false;
  }
}

export class PtyManager {
  private navPty: IPty | null = null;
  private terminalPtys = new Map<string, IPty>();
  private dirCache = new Map<string, FileSystemItem[]>(); // key: absolutePath
  private currentPath: string;
  private cmdCounter = 0;
  private cachedEditor: string | null | undefined;

  constructor(homeDir: string) {
    this.currentPath = homeDir;
  }

  // ── Navigation PTY ────────────────────────────────────────────────────────

  startNavPty(): void {
    const shell =
      process.env['SHELL'] ??
      (process.platform === 'win32' ? 'powershell.exe' : '/bin/bash');

    this.navPty = pty.spawn(shell, [], {
      name: 'xterm-color',
      cols: 200,
      rows: 24,
      cwd: this.currentPath,
      env: process.env as Record<string, string>,
    });

    this.navPty.onExit(({ exitCode }) => {
      console.warn(`[pty] navPty exited (code=${exitCode}), restarting in 1s…`);
      this.navPty = null;
      setTimeout(() => {
        if (!this.navPty) this.startNavPty();
      }, 1000);
    });
  }

  // Injects a command into the navPty and resolves with its stdout.
  // Uses printf sentinels that appear on their own lines so they are
  // distinguishable from the shell echo of the command text.
  private runNavCommand(cmd: string): Promise<string> {
    if (!this.navPty) {
      console.warn('[pty] navPty was not running, starting now…');
      this.startNavPty();
    }

    const id = ++this.cmdCounter;
    const start = `__PNS${id}__`;
    const end = `__PNE${id}__`;

    return new Promise<string>((resolve, reject) => {
      let rawBuf = '';

      const sub = this.navPty!.onData((chunk) => {
        rawBuf += chunk;
        const clean = stripAnsi(rawBuf);

        // The echoed command line contains the sentinel as part of a printf
        // argument string (e.g. printf '\n__PNS1__\n'), NOT as a bare token
        // on its own line.  We look for a literal newline immediately before
        // and after the sentinel to skip that echo.
        const startIdx = clean.indexOf(`\n${start}\n`);
        if (startIdx === -1) return;

        const contentStart = startIdx + start.length + 2; // skip \n + sentinel + \n
        const endIdx = clean.indexOf(`\n${end}`, contentStart);
        if (endIdx === -1) return;

        sub.dispose();
        resolve(clean.slice(contentStart, endIdx).trim());
      });

      // single-quoted args: printf interprets \n as a newline
      this.navPty!.write(
        `printf '\\n${start}\\n' && ${cmd} && printf '\\n${end}\\n'\r`,
      );

      const t = setTimeout(() => {
        sub.dispose();
        reject(new Error(`navPty command timed out: ${cmd}`));
      }, 10_000);
      t.unref();
    });
  }

  async listDirectory(dirPath: string, forceRefresh = false): Promise<FileSystemItem[]> {
    if (!forceRefresh && this.dirCache.has(dirPath)) {
      return this.dirCache.get(dirPath)!;
    }

    const output = await this.runNavCommand(`ls -1p "${dirPath}" 2>/dev/null`);
    const items: FileSystemItem[] = (output ? output.split('\n').filter(Boolean) : [])
      .map((line) => {
        const isDir = line.endsWith('/');
        const name = isDir ? line.slice(0, -1) : line;
        const absolutePath = path.join(dirPath, name);
        return {
          id: absolutePath,
          name,
          type: (isDir ? 'dir' : 'file') as FileSystemItem['type'],
          absolutePath,
        };
      });

    this.dirCache.set(dirPath, items);
    return items;
  }

  // Navigate to a directory and return its listing (cache-aware).
  async navigateTo(dirPath: string, forceRefresh = false): Promise<FileSystemItem[]> {
    this.currentPath = dirPath;
    return this.listDirectory(dirPath, forceRefresh);
  }

  clearCache(): void {
    this.dirCache.clear();
  }

  clearCacheForDirectory(dirPath: string): void {
    this.dirCache.delete(dirPath);
  }

  getCurrentPath(): string { return this.currentPath; }
  setCurrentPath(p: string): void { this.currentPath = p; }

  // ── Terminal PTYs (one per mobile terminal session) ──────────────────────

  startTerminal(
    sessionId: string,
    cwd: string,
    cols: number,
    rows: number,
    onData: (data: string) => void,
    onExit: (exitCode: number) => void,
  ): void {
    const shell =
      process.env['SHELL'] ??
      (process.platform === 'win32' ? 'powershell.exe' : '/bin/bash');

    const term = pty.spawn(shell, [], {
      name: 'xterm-256color',
      cols,
      rows,
      cwd,
      env: process.env as Record<string, string>,
    });

    term.onData(onData);
    term.onExit(({ exitCode }) => {
      this.terminalPtys.delete(sessionId);
      onExit(exitCode);
    });

    this.terminalPtys.set(sessionId, term);
  }

  // Returns the first available terminal text editor, cached for reuse.
  detectEditor(): string | null {
    if (this.cachedEditor === undefined) {
      this.cachedEditor = EDITOR_CANDIDATES.find(commandExists) ?? null;
    }
    return this.cachedEditor;
  }

  // Opens a file directly in the detected editor (no shell wrapper), so the
  // PTY exits when the user quits the editor (e.g. :wq, :q!, Ctrl+X).
  startEditor(
    sessionId: string,
    filePath: string,
    cols: number,
    rows: number,
    onData: (data: string) => void,
    onExit: (exitCode: number, error?: string) => void,
  ): void {
    const editor = this.detectEditor();
    if (!editor) {
      onExit(1, 'No terminal text editor (vim or vi) found on this workstation.');
      return;
    }

    const term = pty.spawn(editor, [filePath], {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: path.dirname(filePath),
      env: process.env as Record<string, string>,
    });

    term.onData(onData);
    term.onExit(({ exitCode }) => {
      this.terminalPtys.delete(sessionId);
      onExit(exitCode);
    });

    this.terminalPtys.set(sessionId, term);
  }

  writeToTerminal(sessionId: string, data: string): void {
    this.terminalPtys.get(sessionId)?.write(data);
  }

  resizeTerminal(sessionId: string, cols: number, rows: number): void {
    this.terminalPtys.get(sessionId)?.resize(cols, rows);
  }

  killTerminal(sessionId: string): void {
    const term = this.terminalPtys.get(sessionId);
    if (term) {
      try { term.kill(); } catch { /* already dead */ }
      this.terminalPtys.delete(sessionId);
    }
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  killAll(): void {
    if (this.navPty) {
      try { this.navPty.kill(); } catch { /* already dead */ }
      this.navPty = null;
    }
    for (const [sessionId, term] of this.terminalPtys) {
      try { term.kill(); } catch { /* already dead */ }
      this.terminalPtys.delete(sessionId);
    }
  }
}
