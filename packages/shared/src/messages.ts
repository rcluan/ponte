import type { FileSystemItem } from './types.js';

// All WebSocket message types exchanged between workstation ↔ API ↔ mobile

export type MessageType =
  | 'WorkstationConnected'
  | 'WorkstationDisconnected'
  | 'WorkstationHibernating'
  | 'DirectoryListing'
  | 'NavigateRequest'
  | 'TerminalSessionStart'
  | 'TerminalSessionStop'
  | 'TerminalSessionEnd'
  | 'TerminalInput'
  | 'TerminalOutput'
  | 'TerminalResize'
  | 'EditorSessionStart'
  | 'EditorSessionEnd'
  | 'PairingRequest'
  | 'PairingChallenge'
  | 'PairingCodeSubmit'
  | 'PairingResult'
  | 'FileReadRequest'
  | 'FileData'
  | 'DeleteRequest'
  | 'DeleteResult'
  | 'WorkstationInfoRequest'
  | 'WorkstationInfo'
  | 'HandshakeInit'
  | 'HandshakeAck'
  | 'EncryptedMessage';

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

// Desktop → API → Mobile: workstation's machine is about to sleep (best-effort,
// sent on OS suspend). Distinct from WorkstationDisconnected so mobile can show
// a "sleeping" state instead of "offline".
export interface WorkstationHibernatingMessage extends BaseMessage {
  type: 'WorkstationHibernating';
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

// Mobile → API → Desktop: start a terminal session in a directory
export interface TerminalSessionStartMessage extends BaseMessage {
  type: 'TerminalSessionStart';
  sessionId: string;
  cwd: string;
  cols: number;
  rows: number;
}

// Mobile → API → Desktop: stop a terminal session
export interface TerminalSessionStopMessage extends BaseMessage {
  type: 'TerminalSessionStop';
  sessionId: string;
}

// Desktop → API → Mobile: terminal process exited
export interface TerminalSessionEndMessage extends BaseMessage {
  type: 'TerminalSessionEnd';
  sessionId: string;
  exitCode?: number;
}

// Mobile → API → Desktop: input typed into the terminal
export interface TerminalInputMessage extends BaseMessage {
  type: 'TerminalInput';
  sessionId: string;
  data: string;
}

// Desktop → API → Mobile: output chunk from the terminal
export interface TerminalOutputMessage extends BaseMessage {
  type: 'TerminalOutput';
  sessionId: string;
  data: string;
}

// Mobile → API → Desktop: terminal viewport resized
export interface TerminalResizeMessage extends BaseMessage {
  type: 'TerminalResize';
  sessionId: string;
  cols: number;
  rows: number;
}

// Mobile → API → Desktop: open a file in the workstation's terminal text editor
export interface EditorSessionStartMessage extends BaseMessage {
  type: 'EditorSessionStart';
  sessionId: string;
  path: string;
  cols: number;
  rows: number;
}

// Desktop → API → Mobile: editor process exited (file closed)
export interface EditorSessionEndMessage extends BaseMessage {
  type: 'EditorSessionEnd';
  sessionId: string;
  exitCode?: number;
  error?: string;
}

// Mobile → API → Desktop: mobile wants to pair
export interface PairingRequestMessage extends BaseMessage {
  type: 'PairingRequest';
}

// Desktop → API → Mobile: code shown on workstation, waiting for input
export interface PairingChallengeMessage extends BaseMessage {
  type: 'PairingChallenge';
}

// Mobile → API → Desktop: code the user typed
export interface PairingCodeSubmitMessage extends BaseMessage {
  type: 'PairingCodeSubmit';
  code: string;
}

// Desktop → API → Mobile: pairing outcome
export interface PairingResultMessage extends BaseMessage {
  type: 'PairingResult';
  accepted: boolean;
  homeDirectory?: string;   // only present when accepted: true
  workstationName?: string; // hostname, only present when accepted: true
}

// API → Desktop (via WS): request to read a file and return its content
export interface FileReadRequestMessage extends BaseMessage {
  type: 'FileReadRequest';
  path: string;
  requestId: string;
}

// Desktop → API (via WS): file content in response to FileReadRequest
export interface FileDataMessage extends BaseMessage {
  type: 'FileData';
  path: string;
  content: string; // base64-encoded bytes; empty string when error is set
  mimeType: string;
  requestId: string;
  error?: string;
}

// Mobile → API → Desktop: delete a file at the given path
export interface DeleteRequestMessage extends BaseMessage {
  type: 'DeleteRequest';
  path: string;
}

// Desktop → API → Mobile: outcome of a delete operation
export interface DeleteResultMessage extends BaseMessage {
  type: 'DeleteResult';
  path: string;
  success: boolean;
  error?: string;
}

// Mobile → API → Desktop: request workstation OS/storage details
export interface WorkstationInfoRequestMessage extends BaseMessage {
  type: 'WorkstationInfoRequest';
}

// Desktop → API → Mobile: workstation OS/storage details
export interface WorkstationInfoMessage extends BaseMessage {
  type: 'WorkstationInfo';
  hostname: string;
  osName: string;       // e.g. "macOS", "Windows", "Ubuntu", "Red Hat Enterprise Linux"
  osVersion: string;    // e.g. "14.5", "11", "22.04"
  totalStorage: number;  // bytes
  freeStorage: number;   // bytes
}

// Mobile → API → Desktop: initiates E2E handshake, sent in plaintext
export interface HandshakeInitMessage extends BaseMessage {
  type: 'HandshakeInit';
  ephemeralPublicKey: string; // base64-encoded X25519 public key
}

// Desktop → API → Mobile: completes E2E handshake, sent in plaintext
export interface HandshakeAckMessage extends BaseMessage {
  type: 'HandshakeAck';
  ephemeralPublicKey: string; // base64-encoded X25519 public key
}

// Wrapper for all encrypted messages after handshake
export interface EncryptedMessage extends BaseMessage {
  type: 'EncryptedMessage';
  nonce: string;      // base64-encoded 24-byte nonce
  ciphertext: string; // base64-encoded XSalsa20-Poly1305 ciphertext
}

export type PonteMessage =
  | WorkstationConnectedMessage
  | WorkstationDisconnectedMessage
  | WorkstationHibernatingMessage
  | NavigateRequestMessage
  | DirectoryListingMessage
  | TerminalSessionStartMessage
  | TerminalSessionStopMessage
  | TerminalSessionEndMessage
  | TerminalInputMessage
  | TerminalOutputMessage
  | TerminalResizeMessage
  | EditorSessionStartMessage
  | EditorSessionEndMessage
  | PairingRequestMessage
  | PairingChallengeMessage
  | PairingCodeSubmitMessage
  | PairingResultMessage
  | FileReadRequestMessage
  | FileDataMessage
  | DeleteRequestMessage
  | DeleteResultMessage
  | WorkstationInfoRequestMessage
  | WorkstationInfoMessage
  | HandshakeInitMessage
  | HandshakeAckMessage
  | EncryptedMessage;
