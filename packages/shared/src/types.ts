export interface FileSystemItem {
  id: string;           // equals absolutePath — stable, survives force-refresh
  name: string;
  type: 'dir' | 'file';
  absolutePath: string;
}

export type SessionState = 'idle' | 'starting' | 'waiting_input' | 'processing' | 'stopped';

export interface Device {
  id: string;
  name: string;
  os: 'darwin' | 'linux' | 'win32';
  shell: 'bash' | 'zsh' | 'powershell' | 'cmd';
  homeDirectory: string;
  connectedAt: string; // ISO 8601
  online: boolean;
}
