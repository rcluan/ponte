import pty from 'node-pty';
import path from 'path';
import fs from 'fs/promises';
import { execFileSync } from 'child_process';
import type { IPty } from 'node-pty';
import type { FileSystemItem } from '@ponte/shared';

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
  private terminalPtys = new Map<string, IPty>();
  private dirCache = new Map<string, FileSystemItem[]>(); // key: absolutePath
  private currentPath: string;
  private cachedEditor: string | null | undefined;

  constructor(homeDir: string) {
    this.currentPath = homeDir;
  }

  // ── Directory listing ────────────────────────────────────────────────────

  async listDirectory(dirPath: string, forceRefresh = false): Promise<FileSystemItem[]> {
    if (!forceRefresh && this.dirCache.has(dirPath)) {
      return this.dirCache.get(dirPath)!;
    }

    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    const items: FileSystemItem[] = [];

    for (const entry of entries) {
      const absolutePath = path.join(dirPath, entry.name);
      try {
        const stat = await fs.stat(absolutePath);
        items.push({
          id: absolutePath,
          name: entry.name,
          type: (stat.isDirectory() ? 'dir' : 'file') as FileSystemItem['type'],
          absolutePath,
          size: stat.size,
          createdAt: stat.birthtimeMs,
          modifiedAt: stat.mtimeMs,
        });
      } catch {
        // entry disappeared or is inaccessible between readdir and stat — skip it
      }
    }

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
    for (const [sessionId, term] of this.terminalPtys) {
      try { term.kill(); } catch { /* already dead */ }
      this.terminalPtys.delete(sessionId);
    }
  }
}
