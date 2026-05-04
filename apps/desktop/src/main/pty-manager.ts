import pty from 'node-pty';
import type { IPty } from 'node-pty';
import type { FileSystemItem } from '@ponte/shared';

function stripAnsi(str: string): string {
  return str
    .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '') // CSI sequences
    .replace(/\x1b\][^\x07]*\x07/g, '')     // OSC sequences
    .replace(/\r/g, '');
}

export class PtyManager {
  private navPty: IPty | null = null;
  private claudePtys = new Map<string, IPty>();
  private currentPath: string;
  private cmdCounter = 0;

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
  }

  // Injects a command into the navPty and resolves with its stdout.
  // Uses printf sentinels that appear on their own lines so they are
  // distinguishable from the shell echo of the command text.
  private runNavCommand(cmd: string): Promise<string> {
    if (!this.navPty) throw new Error('navPty is not started');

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

  async listDirectory(dirPath: string): Promise<FileSystemItem[]> {
    const output = await this.runNavCommand(`ls -1p "${dirPath}" 2>/dev/null`);
    if (!output) return [];

    return output
      .split('\n')
      .filter(Boolean)
      .map((line) => ({
        name: line.endsWith('/') ? line.slice(0, -1) : line,
        type: (line.endsWith('/') ? 'dir' : 'file') as FileSystemItem['type'],
      }));
  }

  getCurrentPath(): string { return this.currentPath; }
  setCurrentPath(p: string): void { this.currentPath = p; }

  // ── Claude PTYs (one per project path) ───────────────────────────────────

  getClaudePty(path: string): IPty | undefined {
    return this.claudePtys.get(path);
  }

  setClaudePty(path: string, p: IPty): void {
    this.claudePtys.set(path, p);
  }

  killClaudePty(path: string): void {
    const p = this.claudePtys.get(path);
    if (p) {
      try { p.kill(); } catch { /* already dead */ }
      this.claudePtys.delete(path);
    }
  }

  activeSessions(): string[] {
    return [...this.claudePtys.keys()];
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  killAll(): void {
    if (this.navPty) {
      try { this.navPty.kill(); } catch { /* already dead */ }
      this.navPty = null;
    }
    for (const [path, p] of this.claudePtys) {
      try { p.kill(); } catch { /* already dead */ }
      this.claudePtys.delete(path);
    }
  }
}
