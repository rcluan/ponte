import os from 'os';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

export interface SystemInfo {
  hostname: string;
  osName: string;
  osVersion: string;
  totalStorage: number; // bytes
  freeStorage: number;  // bytes
}

function getOsNameAndVersion(): { osName: string; osVersion: string } {
  if (process.platform === 'darwin') {
    try {
      const osName = execFileSync('sw_vers', ['-productName']).toString().trim();
      const osVersion = execFileSync('sw_vers', ['-productVersion']).toString().trim();
      return { osName, osVersion };
    } catch {
      return { osName: 'macOS', osVersion: os.release() };
    }
  }

  if (process.platform === 'linux') {
    try {
      const content = fs.readFileSync('/etc/os-release', 'utf-8');
      const fields = new Map<string, string>();
      for (const line of content.split('\n')) {
        const idx = line.indexOf('=');
        if (idx === -1) continue;
        fields.set(line.slice(0, idx), line.slice(idx + 1).replace(/^"|"$/g, ''));
      }
      return {
        osName: fields.get('NAME') ?? 'Linux',
        osVersion: fields.get('VERSION_ID') ?? os.release(),
      };
    } catch {
      return { osName: 'Linux', osVersion: os.release() };
    }
  }

  if (process.platform === 'win32') {
    // os.release() returns a kernel version like "10.0.22631"; build >= 22000 is Windows 11
    const build = Number(os.release().split('.')[2] ?? 0);
    return { osName: 'Windows', osVersion: build >= 22000 ? '11' : '10' };
  }

  return { osName: process.platform, osVersion: os.release() };
}

function getStorage(homeDir: string): { totalStorage: number; freeStorage: number } {
  try {
    if (process.platform === 'win32') {
      const drive = path.parse(homeDir).root.replace(/\\$/, '');
      const output = execFileSync('wmic', [
        'logicaldisk', 'where', `DeviceID='${drive}'`, 'get', 'Size,FreeSpace', '/format:value',
      ]).toString();
      const totalStorage = Number(/Size=(\d+)/.exec(output)?.[1] ?? 0);
      const freeStorage = Number(/FreeSpace=(\d+)/.exec(output)?.[1] ?? 0);
      return { totalStorage, freeStorage };
    }

    const output = execFileSync('df', ['-k', homeDir]).toString().trim();
    const fields = output.split('\n').pop()!.split(/\s+/);
    // Filesystem 1K-blocks Used Available Capacity Mounted-on
    const totalStorage = Number(fields[1]) * 1024;
    const freeStorage = Number(fields[3]) * 1024;
    return { totalStorage, freeStorage };
  } catch {
    return { totalStorage: 0, freeStorage: 0 };
  }
}

export function getSystemInfo(homeDir: string): SystemInfo {
  const { osName, osVersion } = getOsNameAndVersion();
  const { totalStorage, freeStorage } = getStorage(homeDir);
  return { hostname: os.hostname(), osName, osVersion, totalStorage, freeStorage };
}
