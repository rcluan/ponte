import type { FileSystemItem, SessionState } from './types.js';

// All WebSocket message types exchanged between workstation ↔ API ↔ mobile

export type MessageType =
  | 'WorkstationConnected'
  | 'WorkstationDisconnected'
  | 'DirectoryListing'
  | 'NavigateRequest'
  | 'ClaudeSessionStart'
  | 'ClaudeSessionStop'
  | 'ClaudeInput'
  | 'ClaudeOutput'
  | 'SessionStatus';

export interface BaseMessage {
  type: MessageType;
  requestId?: string;
}

// Desktop → API: workstation comes online
export interface WorkstationConnectedMessage extends BaseMessage {
  type: 'WorkstationConnected';
  workstationId: string;
  workstationName: string;
  os: 'darwin' | 'linux' | 'win32';
  shell: 'bash' | 'zsh' | 'powershell' | 'cmd';
  homeDirectory: string;
}

// Desktop → API: workstation goes offline
export interface WorkstationDisconnectedMessage extends BaseMessage {
  type: 'WorkstationDisconnected';
  workstationId: string;
}

// Mobile → API → Desktop: navigate to a directory
export interface NavigateRequestMessage extends BaseMessage {
  type: 'NavigateRequest';
  path: string;
  forceRefresh?: boolean;
}

// Desktop → API → Mobile: directory contents
export interface DirectoryListingMessage extends BaseMessage {
  type: 'DirectoryListing';
  path: string;
  items: FileSystemItem[];
}

// Mobile → API → Desktop: start Claude Code in a directory
export interface ClaudeSessionStartMessage extends BaseMessage {
  type: 'ClaudeSessionStart';
  path: string;
}

// Mobile → API → Desktop: stop a Claude session
export interface ClaudeSessionStopMessage extends BaseMessage {
  type: 'ClaudeSessionStop';
  path: string;
}

// Mobile → API → Desktop: send input to Claude
export interface ClaudeInputMessage extends BaseMessage {
  type: 'ClaudeInput';
  path: string;
  text: string;
}

// Desktop → API → Mobile: output chunk from Claude
export interface ClaudeOutputMessage extends BaseMessage {
  type: 'ClaudeOutput';
  path: string;
  text: string;
}

// Desktop → API → Mobile: Claude session state changed
export interface SessionStatusMessage extends BaseMessage {
  type: 'SessionStatus';
  path: string;
  status: SessionState;
}

export type PonteMessage =
  | WorkstationConnectedMessage
  | WorkstationDisconnectedMessage
  | NavigateRequestMessage
  | DirectoryListingMessage
  | ClaudeSessionStartMessage
  | ClaudeSessionStopMessage
  | ClaudeInputMessage
  | ClaudeOutputMessage
  | SessionStatusMessage;
