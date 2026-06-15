export interface FileSystemItem {
  id: string;           // equals absolutePath — stable, survives force-refresh
  name: string;
  type: 'dir' | 'file';
  absolutePath: string;
  size: number;         // bytes; for directories this is the inode size, not recursive content size
  createdAt: number;     // Unix ms
  modifiedAt: number;    // Unix ms
}

export interface Workstation {
  id: string;
  name: string;
  os: 'darwin' | 'linux' | 'win32';
  shell: 'bash' | 'zsh' | 'powershell' | 'cmd';
  homeDirectory: string;
  ipAddress: string | null;
  connectedAt: string; // ISO 8601
  online: boolean;
}
