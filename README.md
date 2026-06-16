# Ponte

Ponte turns your computer into something you can reach from your phone: browse
files, open a real terminal, edit text files with vim/vi, and preview/download
files — all over your local network (or anywhere the API relay is reachable).

This document is a guide to how the project is put together, for future you
(or anyone else) picking the implementation back up.

## Architecture

Three components, one shared types package:

```
┌─────────────────┐        WebSocket        ┌─────────────────┐        WebSocket        ┌─────────────────┐
│  apps/desktop    │ ─────────────────────▶ │   apps/api       │ ◀───────────────────── │  apps/mobile     │
│  (Electron tray  │  clientType=workstation │  (Fastify relay) │   clientType=mobile     │  (Expo / RN)     │
│   app)           │ ◀───────────────────── │                  │ ─────────────────────▶ │                  │
└─────────────────┘                          └─────────────────┘                          └─────────────────┘
        │                                            │
        │ fs / node-pty (terminal, vi/vim,           │ HTTP: /auth, /workstations/register,
        │ directory listing, system info)            │ /workstations/:id/files (file download),
        ▼                                            │ /workstations/reconnect
   local filesystem & shell                          ▼
                                              in-memory store (apps/api/src/store.ts)
```

- **`apps/desktop`** — an Electron app that runs in the system tray on the
  user's machine ("workstation"). It owns the local filesystem and shell, and
  is the only component that ever runs commands or touches files.
- **`apps/api`** — a thin Fastify server. Its WebSocket route (`/ws`) is a
  **dumb relay**: it does not interpret most message types, just forwards them
  between the workstation and any connected mobile clients for that
  workstation. It also exposes a small HTTP API for login, workstation
  registration, reconnect checks, and file downloads.
- **`apps/mobile`** — the Expo/React Native app used on the phone. All UI and
  user interaction lives here; it never talks to the filesystem directly.
- **`packages/shared`** — TypeScript types shared by all three: the
  `PonteMessage` union (the WebSocket protocol) and domain types like
  `FileSystemItem` and `Workstation`.

## Monorepo layout

```
apps/
  api/        Fastify relay + HTTP API
    src/
      index.ts    server bootstrap (registers routes + relay, listens on PORT)
      routes.ts   HTTP endpoints (auth, registration, reconnect, file download)
      relay.ts    /ws WebSocket route — workstation <-> mobile message relay
      store.ts    in-memory state: registered workstations, active sockets,
                   pending file-read requests
  desktop/    Electron tray app
    src/main/
      index.ts        app bootstrap, IPC handlers, main WS message dispatch
      auth.ts          persisted auth token (apps own login state, dev-mode bypass)
      workstation.ts   stable workstationId/localId, IP detection, QR code generation
      ws-client.ts     reconnecting WebSocket client to the API
      pty-manager.ts   directory listing, terminal PTYs, vi/vim editor sessions
      system-info.ts   OS name/version + storage stats (cross-platform)
      tray.ts          system tray menu
      windows.ts       auth / QR code / pairing-code BrowserWindows
  mobile/     Expo Router app (the phone client)
    app/
      index.tsx       splash/redirect — reconnects to saved workstation or sends to /link
      link.tsx        QR scan + 6-digit pairing code flow
      browser.tsx     directory browser (list/grid, sort, navigation)
      workstation.tsx workstation info (OS, storage) + unlink
      viewer.tsx      read-only file preview (WebView)
      editor.tsx      vi/vim editor session (WebView + xterm.js)
      terminal.tsx    full terminal session (WebView + xterm.js)
    src/
      ws-client.ts     WebSocket client + pub/sub for messages & connection status
      storage.ts       AsyncStorage helpers (linked workstation, view mode, sort prefs)
      terminal-html.ts self-contained xterm.js HTML page loaded into WebViews
packages/
  shared/
    src/
      messages.ts  PonteMessage union — the entire WS protocol, one interface per message type
      types.ts     FileSystemItem, Workstation
```

## Message protocol (`packages/shared/src/messages.ts`)

Every WebSocket frame is JSON shaped like one of the `PonteMessage` union
members, each with a `type` discriminant. The relay (`apps/api/src/relay.ts`)
is intentionally dumb:

- A socket connects to `/ws?clientType=workstation|mobile&workstationId=<id>`.
- Any message from the **workstation** is broadcast as-is to every connected
  **mobile** socket for that `workstationId` — *except* `FileData`, which
  resolves a pending HTTP file-download request instead (see below).
- Any message from a **mobile** client is forwarded 1:1 to that workstation's
  socket (if connected).
- When the workstation socket closes, the relay broadcasts
  `WorkstationDisconnected` to all mobile clients for that workstation.

Message families:

| Family | Messages | Purpose |
| --- | --- | --- |
| Presence | `WorkstationConnected`, `WorkstationDisconnected`, `WorkstationHibernating` | workstation comes online / relay detects closed socket / machine is about to sleep |
| Pairing | `PairingRequest`, `PairingChallenge`, `PairingCodeSubmit`, `PairingResult` | first-time linking via QR code + 6-digit code shown on the desktop |
| Directory browsing | `NavigateRequest`, `DirectoryListing` | mobile asks for a path, desktop replies with `FileSystemItem[]` (cached per-directory, `forceRefresh` busts the cache) |
| Terminal | `TerminalSessionStart/Stop/End`, `TerminalInput`, `TerminalOutput`, `TerminalResize` | full PTY session, multiplexed by `sessionId` |
| Editor | `EditorSessionStart`, `EditorSessionEnd` | opens vi/vim in a PTY for a given file; reuses the `TerminalInput`/`TerminalOutput` messages for I/O |
| File transfer | `FileReadRequest`, `FileData`, `DeleteRequest`, `DeleteResult` | `FileReadRequest`/`FileData` back the HTTP download endpoint; delete is used by the browser |
| Workstation info | `WorkstationInfoRequest`, `WorkstationInfo` | OS name/version + total/free storage, shown on the workstation info screen |

### HTTP endpoints (`apps/api/src/routes.ts`)

- `POST /auth/login` — auth skeleton, currently always returns a dev token.
- `POST /workstations/register` — idempotent registration by `localId`,
  returns a stable `workstationId`.
- `POST /workstations/reconnect` — given `workstationId` + `lastConnectedAt`,
  tells mobile whether re-pairing is required (>10 min gap).
- `GET /workstations/:workstationId/files?path=...` — downloads a file. The
  API sends a `FileReadRequest` over the workstation's WS connection and
  resolves the HTTP response when the matching `FileData` arrives (30s
  timeout). Used by the viewer and "share/download" actions.

## Features

### Linking a workstation (QR + pairing code)

1. Desktop: tray menu → "Show QR Code" opens a window with a QR code encoding
   `{ workstationId, api }` (API URL derived from the machine's LAN IP).
2. Mobile (`link.tsx`): scans the QR code, connects to that API/workstation
   over WS as `clientType=mobile`, and sends `PairingRequest`.
3. Desktop generates a random 6-digit code, shows it in a small window
   (`createPairingCodeWindow`), and replies `PairingChallenge`.
4. Mobile prompts for the code, sends `PairingCodeSubmit`.
5. Desktop checks the code (60s timeout) and replies `PairingResult`. On
   success it includes `homeDirectory`, which mobile persists via
   `saveLinkedWorkstation` (`apps/mobile/src/storage.ts`) and uses as the
   initial directory / terminal cwd.

On subsequent app launches, `index.tsx` reconnects directly using the saved
`workstationId`/`api` — no QR scan needed unless the workstation has been
offline long enough to require re-pairing (`/workstations/reconnect`, not yet
wired into the mobile reconnect flow).

### Directory browser (`browser.tsx`)

- Lists `FileSystemItem[]` via `NavigateRequest` → `DirectoryListing`.
  Desktop caches each directory's listing (`PtyManager.dirCache`); navigating
  back into a cached directory doesn't re-`stat` everything, but a manual
  refresh (`forceRefresh: true`) busts the cache for that path.
- **View mode**: list or grid (2 columns on narrow screens, 3 on ≥600px wide,
  via `useWindowDimensions`). Persisted with `getViewMode`/`saveViewMode`.
- **Sort**: by name, size, created date, or modified date, ascending or
  descending, via an action sheet. Persisted with `getSortPref`/`saveSortPref`.
  Sorting happens client-side (`sortItems` in `browser.tsx`).
- Header buttons (left to right): open terminal in current directory, toggle
  view mode, open sort menu, open workstation info screen.
- Tapping a directory navigates in; tapping a file opens the viewer
  (`viewer.tsx`) for preview, with options to download (via the HTTP file
  endpoint) or delete (`DeleteRequest`/`DeleteResult`, which also invalidates
  the desktop's directory cache for that folder).

`FileSystemItem` (`packages/shared/src/types.ts`) carries `size` (bytes),
`createdAt`/`modifiedAt` (Unix ms from `stat.birthtimeMs`/`mtimeMs`), and `id`
= `absolutePath` (stable across force-refreshes, used as list keys).

### Terminal (`terminal.tsx`)

A full PTY session multiplexed over the existing WebSocket. The mobile screen
hosts an `xterm.js` terminal inside a `WebView` (`src/terminal-html.ts`,
loaded as an inline HTML string, communicating via
`postMessage`/`ReactNativeWebView.postMessage`). On the desktop side,
`PtyManager.startTerminal` spawns the user's shell (`$SHELL`, or
`powershell.exe` on Windows) with `node-pty`, streaming output as
`TerminalOutput` and accepting `TerminalInput`/`TerminalResize`. A small
toolbar provides Clear / Ctrl+C / Ctrl+D buttons for keys that are awkward on
a mobile keyboard.

### Editor (`editor.tsx`)

Opens a file directly in `vim` or `vi` (`PtyManager.startEditor` — whichever
is found first via `detectEditor()`/`commandExists()`; **nano is deliberately
excluded** because the mobile toolbar sends vi/vim modal key sequences like
`Esc`, `:wq`, `dd`, which nano would insert as literal text). Reuses the same
`xterm.js` WebView and `TerminalOutput`/`TerminalInput` messages as the
terminal screen, but under a separate `EditorSessionStart`/`EditorSessionEnd`
pair so the desktop can run the editor without a shell wrapper (so the PTY
exits cleanly on `:wq`/`:q!`). The toolbar adds vim-specific buttons (Esc,
Insert, `:`, arrow keys, Undo, Delete Line, Save, Save & Exit, Discard with a
confirmation prompt).

### Viewer (`viewer.tsx`)

Read-only preview of a file via `WebView`, pointed at the HTTP download URL
(`GET /workstations/:id/files?path=...`). Works for anything a mobile WebView
can render (text, images, PDFs, etc.); the desktop refuses to serve files
over 20MB (`FILE_MAX_BYTES` in `apps/desktop/src/main/index.ts`).

### Workstation info (`workstation.tsx`)

Sends `WorkstationInfoRequest` on connect (and whenever the connection
transitions to `'connected'`); desktop replies with `WorkstationInfo`
(hostname, OS name/version, total/free storage in bytes — computed by
`apps/desktop/src/main/system-info.ts`, which uses `sw_vers` on macOS,
`/etc/os-release` on Linux, `os.release()` build-number heuristics + `wmic`
on Windows, and `df -k` for POSIX storage). Also shows storage as a usage bar,
and hosts the **Unlink workstation** action (clears the saved link and routes
back to `/link`).

### Sleep / hibernate handling

When the workstation's machine goes to sleep, the desktop sends
`WorkstationHibernating` (best-effort, via Electron `powerMonitor`'s
`'suspend'` event) before the OS suspends. Mobile receives this and shows a
distinct "🌙 Workstation is sleeping" screen — different from the "offline"
screen shown when the connection is simply lost.

When the machine wakes, the desktop calls `reconnectNow()` on the
`'resume'` event, forcing an immediate fresh connection (bypassing the normal
reconnect backoff — OS timers don't fire during sleep so the backoff may never
trigger). The desktop resends `WorkstationConnected`, which clears the sleeping
state on mobile and refreshes the directory listing and workstation info.

One subtle design point: `WorkstationDisconnected` does **not** clear the
sleeping flag on mobile. The API relay always broadcasts `WorkstationDisconnected`
when the workstation socket closes, which also happens naturally during sleep.
Only `WorkstationConnected` and `DirectoryListing` clear the flag, since those
confirm the machine is actually awake and responsive.

The tray menu has a **Prevent Sleep** checkbox that calls
`powerSaveBlocker.start('prevent-app-suspension')` / `.stop()` to optionally
block system sleep while Ponte is running.

## Running locally

Requires Node ≥20, pnpm ≥9.

```sh
pnpm install

# Runs apps/api (tsx watch) + apps/desktop (electron-vite dev) + shared's
# tsc --watch, via turbo. The desktop app launches an Electron window.
pnpm dev

# Mobile is run separately (Expo dev server):
cd apps/mobile
pnpm start   # then scan the QR with Expo Go, or pnpm ios / pnpm android
```

By default the API listens on port 3001 (`PORT` env var) and the desktop app
connects to `http://localhost:3001` (`PONTE_API_URL` env var) — override
`PONTE_API_URL` on both desktop and mobile (via the QR payload's `api` field,
which is derived from the desktop's LAN IP) to point at a non-default host.

In `NODE_ENV=development`, desktop auth/registration is bypassed with a
deterministic dev token/workstation id (see `auth.ts`/`workstation.ts`), so
you don't need a real API login to exercise the relay end-to-end.

Typecheck everything with `pnpm typecheck` (runs `tsc --noEmit` per package
via turbo, after building `packages/shared`).

## Known limitations / open items

- **Auth is a skeleton**: `/auth/login` always returns a dev token, and
  `/workstations/register` doesn't validate the `Authorization` header yet.
- **Single workstation per mobile client**: `storage.ts` persists exactly one
  `LinkedWorkstation`. Multi-workstation support (saved list + switcher) is
  planned but not implemented.
- **`apps/desktop/out/`** is a built/tracked output directory with local
  drift unrelated to source changes — be careful not to accidentally commit
  stale build artifacts from it.
