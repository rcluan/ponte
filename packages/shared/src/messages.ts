import type { FileSystemItem, SessionState } from './types.js';

// All WebSocket message types exchanged between desktop ↔ API ↔ mobile

export type MessageType =
  | 'DeviceConnected'
  | 'DeviceDisconnected'
  | 'DirectoryListing'
  | 'NavigateRequest'
  | 'ClaudeSessionStart'
  | 'ClaudeSessionStop'
  | 'ClaudeInput'
  | 'ClaudeOutput'
  | 'SessionStatus';

export interface BaseMessage {
  type: MessageType;
  requestId?: string; // for correlating responses to requests
}

// Desktop → API: desktop app comes online and identifies itself
export interface DeviceConnectedMessage extends BaseMessage {
  type: 'DeviceConnected';
  deviceId: string;
  deviceName: string;
  os: 'darwin' | 'linux' | 'win32';
  shell: 'bash' | 'zsh' | 'powershell' | 'cmd';
  homeDirectory: string;
}

// Desktop → API: desktop app goes offline
export interface DeviceDisconnectedMessage extends BaseMessage {
  type: 'DeviceDisconnected';
  deviceId: string;
}

// Mobile → API → Desktop: mobile requests directory listing
export interface NavigateRequestMessage extends BaseMessage {
  type: 'NavigateRequest';
  path: string; // absolute path to navigate to
}

// Desktop → API → Mobile: response to NavigateRequest or initial listing
export interface DirectoryListingMessage extends BaseMessage {
  type: 'DirectoryListing';
  path: string;
  items: FileSystemItem[];
}

// Mobile → API → Desktop: start Claude Code in a given directory
export interface ClaudeSessionStartMessage extends BaseMessage {
  type: 'ClaudeSessionStart';
  path: string; // absolute path to start Claude Code in
}

// Mobile → API → Desktop: stop the current Claude Code session
export interface ClaudeSessionStopMessage extends BaseMessage {
  type: 'ClaudeSessionStop';
}

// Mobile → API → Desktop: user sends a message to Claude
export interface ClaudeInputMessage extends BaseMessage {
  type: 'ClaudeInput';
  text: string;
}

// Desktop → API → Mobile: new output from Claude PTY
export interface ClaudeOutputMessage extends BaseMessage {
  type: 'ClaudeOutput';
  text: string; // raw output chunk from Claude Code
}

// Desktop → API → Mobile: Claude session state changed
export interface SessionStatusMessage extends BaseMessage {
  type: 'SessionStatus';
  status: SessionState;
  path?: string; // active session path, if any
}

// Union of all message types for exhaustive handling
export type PonteMessage =
  | DeviceConnectedMessage
  | DeviceDisconnectedMessage
  | NavigateRequestMessage
  | DirectoryListingMessage
  | ClaudeSessionStartMessage
  | ClaudeSessionStopMessage
  | ClaudeInputMessage
  | ClaudeOutputMessage
  | SessionStatusMessage;
