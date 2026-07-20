# Ponte

Ponte turns your computer into something you can reach from your phone: browse
files, open a real terminal, edit text files with vim/vi, and preview/download
files — all from anywhere the relay is reachable.

This document is a guide to how the project is put together, for future you
(or anyone else) picking the implementation back up.

## Architecture

Four components, one shared types package:

```
┌─────────────────┐        WebSocket        ┌─────────────────┐        WebSocket        ┌─────────────────┐
│  apps/desktop    │ ─────────────────────▶ │   apps/api       │ ◀───────────────────── │  apps/mobile     │
│  (Electron tray  │  clientType=workstation │  (Fastify relay) │   clientType=mobile     │  (Expo / RN)     │
│   app)           │ ◀───────────────────── │                  │ ─────────────────────▶ │  iOS, Android    │
└─────────────────┘                          │                  │                          └─────────────────┘
        │                                    │                  │
        │ fs / node-pty (terminal, vi/vim,   │                  │        WebSocket        ┌─────────────────┐
        │ directory listing, system info)    │                  │ ◀───────────────────── │  apps/mobile     │
        ▼                                    │                  │   clientType=mobile     │  (Expo web PWA)  │
   local filesystem & shell                  │                  │ ─────────────────────▶ └─────────────────┘
                                             │                  │
                                             │ HTTP: /auth, /workstations/register,
                                             │ /workstations/:id/files, /link-codes
                                             ▼
                                       SQLite (users, workstations)
                                       in-memory relay store (apps/api/src/store.ts)
```

- **`apps/desktop`** — an Electron app that runs in the system tray on the
  user's machine ("workstation"). It owns the local filesystem and shell, and
  is the only component that ever runs commands or touches files.
- **`apps/api`** — a thin Fastify server. Its WebSocket route (`/ws`) is a
  **dumb relay**: it does not interpret most message types, just forwards them
  between the workstation and any connected mobile clients for that
  workstation. It also exposes a small HTTP API for auth, workstation
  registration, file downloads, and link codes. Persists users and workstation
  registrations in SQLite via `better-sqlite3`.
- **`apps/mobile`** — the Expo/React Native app. Targets three platforms:
  native iOS, native Android, and web (served as a PWA from Docker). All UI
  and user interaction lives here; it never talks to the filesystem directly.
- **`packages/shared`** — TypeScript types shared by all three: the
  `PonteMessage` union (the WebSocket protocol) and domain types like
  `FileSystemItem` and `Workstation`.

## Monorepo layout

```
apps/
  api/        Fastify relay + HTTP API
    src/
      index.ts    server bootstrap (registers CORS, WebSocket, routes + relay, listens on PORT)
      routes.ts   HTTP endpoints (auth, registration, reconnect, file download, link codes)
      relay.ts    /ws WebSocket route — workstation <-> mobile message relay
      store.ts    in-memory relay state: active sockets, pending file requests, link codes
      db.ts       SQLite setup (better-sqlite3, DATABASE_PATH env var)
      users.ts    user registration/login with bcrypt + random tokens
  desktop/    Electron tray app
    src/main/
      index.ts        app bootstrap, IPC handlers, main WS message dispatch
      workstation.ts  stable workstationId/localId, IP detection, QR/link-code generation
                      (uses app.isPackaged to pick dev vs production API URL)
      ws-client.ts    reconnecting WebSocket client to the API (E2E encrypted)
      crypto.ts       X25519 key exchange + XSalsa20-Poly1305 message encryption (tweetnacl)
      pty-manager.ts  directory listing, terminal PTYs, vi/vim editor sessions
      system-info.ts  OS name/version + storage stats (cross-platform)
      tray.ts         system tray menu
      windows.ts      frameless linking window (QR code + pairing code display)
  mobile/     Expo Router app (the phone client)
    app/
      index.tsx          splash/redirect — reconnects to saved workstation or sends to /link
      link.tsx           QR scan + link code + 6-digit pairing code flow (native)
      link.web.tsx        — web variant: skips camera, defaults to link code entry
      browser.tsx        directory browser (list/grid, sort, navigation)
      workstation.tsx    workstation info (OS, storage) + unlink
      viewer.tsx         read-only file preview (WebView, native)
      viewer.web.tsx      — web variant: iframe pointing at the API file URL
      editor.tsx         vi/vim editor session (WebView + xterm.js, native)
      editor.web.tsx      — web variant: iframe + window.postMessage
      terminal.tsx       full terminal session (WebView + xterm.js, native)
      terminal.web.tsx    — web variant: iframe + window.postMessage
    src/
      ws-client.ts     WebSocket client + pub/sub for messages & connection status
      storage.ts       AsyncStorage helpers (linked workstation, view mode, sort prefs)
      terminal-html.ts self-contained xterm.js HTML page loaded into WebViews/iframes
      file-ops.ts      native: download via expo-file-system + expo-sharing
      file-ops.web.ts  web: download via fetch → blob → <a download>
      LinkView.tsx     reusable link flow component (used in /link)
    .env                local dev: EXPO_PUBLIC_API_URL=http://localhost:3001
    .env.production     EAS production builds: EXPO_PUBLIC_API_URL=https://api.ponteapp.io
packages/
  shared/
    src/
      messages.ts  PonteMessage union — the entire WS protocol, one interface per message type
      types.ts     FileSystemItem, Workstation
deploy/
  docker-compose.prod.yml  production Docker Compose (API + web + nginx + certbot)
  nginx.conf               nginx: HTTP→HTTPS redirect, reverse-proxy for ponteapp.io + api.ponteapp.io
  nginx-spa.conf           nginx config served inside the web container (SPA fallback + asset caching)
Dockerfile        multi-stage build for apps/api (node:22-alpine, pnpm deploy, better-sqlite3 native)
Dockerfile.web    multi-stage build for apps/mobile web export (expo export + nginx:alpine)
docker-compose.yml  local Docker Compose (API on :3001, web PWA on :8080)
```

## Message protocol (`packages/shared/src/messages.ts`)

Every WebSocket frame is JSON shaped like one of the `PonteMessage` union
members, each with a `type` discriminant.

### Relay behaviour (`apps/api/src/relay.ts`)

- A socket connects to `/ws?clientType=workstation|mobile&workstationId=<id>`.
- Any message from the **workstation** is broadcast as-is to every connected
  **mobile** socket for that `workstationId` — *except* `FileData`, which
  resolves a pending HTTP file-download request instead.
- Any message from a **mobile** client is forwarded 1:1 to that workstation's
  socket (if connected).
- When the workstation socket closes, the relay broadcasts
  `WorkstationDisconnected` to all mobile clients for that workstation.

### E2E encryption

After the WebSocket is established, the API sends a `HandshakeInit` message
containing an ephemeral X25519 public key. The desktop (`crypto.ts`) performs
a key exchange using its stored identity private key and replies with
`HandshakeAck`. All subsequent messages between desktop and mobile are wrapped
in `EncryptedMessage` (XSalsa20-Poly1305 via `tweetnacl`). The relay never
sees plaintext for encrypted sessions.

### Message families

| Family | Messages | Purpose |
| --- | --- | --- |
| Presence | `WorkstationConnected`, `WorkstationDisconnected`, `WorkstationHibernating` | workstation comes online / relay detects closed socket / machine is about to sleep |
| Pairing | `PairingRequest`, `PairingChallenge`, `PairingCodeSubmit`, `PairingResult` | first-time linking via QR code or link code + 6-digit confirmation code shown on the desktop |
| Directory browsing | `NavigateRequest`, `DirectoryListing` | mobile asks for a path, desktop replies with `FileSystemItem[]` (cached per-directory, `forceRefresh` busts the cache) |
| Terminal | `TerminalSessionStart/Stop/End`, `TerminalInput`, `TerminalOutput`, `TerminalResize` | full PTY session, multiplexed by `sessionId` |
| Editor | `EditorSessionStart`, `EditorSessionEnd` | opens vi/vim in a PTY for a given file; reuses `TerminalInput`/`TerminalOutput` for I/O |
| File transfer | `FileReadRequest`, `FileData`, `DeleteRequest`, `DeleteResult` | `FileReadRequest`/`FileData` back the HTTP download endpoint; delete is used by the browser |
| Workstation info | `WorkstationInfoRequest`, `WorkstationInfo` | OS name/version + total/free storage, shown on the workstation info screen |

### HTTP endpoints (`apps/api/src/routes.ts`)

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | liveness probe |
| `POST` | `/auth/register` | create account (email + password, ≥8 chars) |
| `POST` | `/auth/login` | returns a bearer token |
| `GET` | `/me/membership` | returns `{ plan }` for the authenticated user |
| `POST` | `/workstations/register` | idempotent registration by `localId`, returns a stable `workstationId` (stored in SQLite) |
| `POST` | `/workstations/reconnect` | given `workstationId` + `lastConnectedAt`, tells mobile whether re-pairing is required (>10 min gap) |
| `GET` | `/workstations/:id/files?path=…` | downloads a file via WS bridge (sends `FileReadRequest`, waits for `FileData`, 30s timeout) |
| `POST` | `/link-codes` | desktop creates a short typeable code (6 chars, A–Z2–9, 10 min TTL) encoding `{ workstationId, publicKey, api }` |
| `GET` | `/link-codes/:code` | mobile resolves a typed code to a workstation payload |

## Features

### Linking a workstation

Two paths to the same pairing flow:

**QR code** (native only):
1. Desktop tray menu → "Show QR Code" opens a window with a QR code encoding
   `{ workstationId, api, publicKey }`.
2. Mobile (`LinkView.tsx`): camera scans the QR code, connects to that
   `api`/`workstationId` over WS as `clientType=mobile`.

**Link code** (works on web and native):
1. Desktop tray menu → "Show QR Code" simultaneously calls `POST /link-codes`
   and displays the short code in the linking window alongside the QR code.
2. Mobile: user types the code → `GET /link-codes/:code` resolves the
   workstation payload → same connection flow as QR.

On web, `LinkView` skips camera permission entirely and defaults to the link
code entry screen (with an optional "Scan with camera" link for native users
on a browser that supports camera access).

**Shared pairing flow** (after QR scan or link code resolution):
1. Mobile connects to `api`/`workstationId` as `clientType=mobile` and sends
   `PairingRequest`.
2. Desktop generates a random 6-digit code, shows it in the linking window,
   and replies `PairingChallenge`.
3. Mobile prompts for the code, sends `PairingCodeSubmit`.
4. Desktop checks the code (60s timeout) and replies `PairingResult`. On
   success it includes `homeDirectory`, which mobile persists via
   `saveLinkedWorkstation` and uses as the initial directory / terminal cwd.

On subsequent app launches, `index.tsx` reconnects directly using the saved
`workstationId`/`api` — no QR scan needed.

### Web PWA (`apps/mobile` web platform)

The mobile app exports to a static web build (`expo export --platform web`)
and is served via nginx in Docker. All screens work on web with platform-
specific overrides:

- **Terminal / Editor**: use `<iframe srcDoc={TERMINAL_HTML}>` with
  `window.postMessage` instead of `react-native-webview`.
- **Viewer**: uses `<iframe src={apiFileUrl}>` instead of a local WebView.
- **File download**: `file-ops.web.ts` uses `fetch → blob → <a download>`
  instead of `expo-file-system` / `expo-sharing`.
- **Link screen**: defaults to link code entry (no camera dependency).

`EXPO_PUBLIC_API_URL` is baked into the web bundle at build time (Expo treats
it like webpack DefinePlugin). Set it via the `EXPO_PUBLIC_API_URL` build arg
in `Dockerfile.web` — the local compose uses `http://localhost:3001`, the
production compose uses `https://api.ponteapp.io`.

### Directory browser, Terminal, Editor, Viewer, Workstation info, Sleep handling

These work exactly as described in the original architecture — see the git
history or inline comments for details. The short version:

- **Browser**: `NavigateRequest` → `DirectoryListing`, client-side sort, list/grid toggle, cached on desktop, download + delete actions.
- **Terminal**: PTY via `node-pty`, streamed through the relay, rendered with `xterm.js` in a WebView/iframe. Toolbar: Clear, Ctrl+C, Ctrl+D.
- **Editor**: opens `vim`/`vi` (nano excluded — toolbar sends modal key sequences). Toolbar: Esc, Insert, `:`, arrows, Undo, Del Line, Save, Save & Exit, Discard.
- **Viewer**: WebView/iframe pointed at `GET /workstations/:id/files`. Max 20 MB.
- **Sleep**: `WorkstationHibernating` on `powerMonitor 'suspend'`; `reconnectNow()` on `'resume'`. Tray has a **Prevent Sleep** toggle.

## Running locally

Requires Node ≥20 and pnpm ≥10.

### With Docker (API + web PWA)

```sh
make install         # install deps and build native modules
make docker-up       # builds and starts API (:3001) and web PWA (:8080)
make desktop         # starts Electron tray app pointing at localhost:3001
```

For native mobile (iOS/Android), run the Expo dev server separately:

```sh
make mobile          # starts Expo dev server (scan QR with Expo Go)
```

Useful Docker commands:

```sh
make docker-up-web   # rebuild + restart only the web container
make docker-up-api   # rebuild + restart only the API container
make docker-down     # stop and remove containers (data volume preserved)
```

### Without Docker (everything local)

```sh
make install
make dev             # starts shared watcher + API (tsx watch) + Electron, all via turbo
make mobile          # in a separate shell — Expo dev server
```

The desktop app uses `app.isPackaged` to choose the API URL: `http://localhost:3001`
in dev builds, `https://api.ponteapp.io` (or `PONTE_API_URL` env override) in
production. This means you do **not** need to set `PONTE_API_URL` when running
`make dev` or `make desktop`.

The API port defaults to `3001` (`PORT` env var). SQLite database path defaults
to `ponte.db` in the working directory (`DATABASE_PATH` env var; Docker mounts
a named volume at `/data/ponte.db`).

### Environment variables

| Variable | Component | Default (dev) | Default (prod) |
| --- | --- | --- | --- |
| `PORT` | API | `3001` | `3001` |
| `DATABASE_PATH` | API | `ponte.db` | `/data/ponte.db` (Docker volume) |
| `CORS_ORIGIN` | API | `true` (all) | `https://ponteapp.io` |
| `PONTE_API_URL` | Desktop | `http://localhost:3001` (via `app.isPackaged`) | `https://api.ponteapp.io` |
| `EXPO_PUBLIC_API_URL` | Mobile web | `http://localhost:3001` | `https://api.ponteapp.io` (baked at build time) |

## Building for distribution

### Web PWA

```sh
make docker-up-web   # rebuilds the Docker image which runs expo export internally
```

### Android / iOS (EAS Build)

The mobile app uses [EAS Build](https://docs.expo.dev/build/introduction/) for
cloud compilation — no local Android SDK or Xcode required.

```sh
make build-android        # APK for sideloading (preview profile)
make build-android-prod   # AAB for Play Store submission (production profile)
make build-ios            # iOS archive for TestFlight (preview profile)
make build-ios-prod       # iOS archive for App Store submission (production profile)
```

Bundle IDs: `io.ponteapp` (iOS) / `io.ponteapp` (Android). EAS project
config lives in `apps/mobile/eas.json`.

## Production deployment (Oracle Cloud / self-hosted)

`deploy/docker-compose.prod.yml` runs four services:

- **`api`** — the Fastify relay, built from `Dockerfile`, with `CORS_ORIGIN=https://ponteapp.io`.
- **`web`** — the Expo web PWA, built from `Dockerfile.web` with
  `EXPO_PUBLIC_API_URL=https://api.ponteapp.io` baked in, served by nginx.
- **`nginx`** — reverse proxy reading `deploy/nginx.conf`:
  - `ponteapp.io` → `web:80` (SPA with `try_files` fallback)
  - `api.ponteapp.io` → `api:3001` (WebSocket-aware: `Upgrade`, `Connection upgrade`, `proxy_read_timeout 3600s`)
  - HTTP on both domains redirects to HTTPS
- **`certbot`** — Let's Encrypt TLS certificate provisioning and renewal.

```sh
# On the server (after docker + docker compose are installed):
cd /srv/ponte
docker compose -f deploy/docker-compose.prod.yml up -d
```

## Known limitations / open items

- **Auth is partially implemented**: register and login work, but the
  `Authorization` header is not yet enforced on most routes (workstation
  registration, file download). The membership endpoint is wired up but
  upgrading to "pro" is not yet available.
- **Single workstation per mobile client**: `storage.ts` persists exactly one
  `LinkedWorkstation`. A workstation switcher (list, rename, unlink) is
  planned.
- **In-memory relay state**: the relay store (`apps/api/src/store.ts`) is
  in-memory. Restarting the API disconnects all active sessions. Workstation
  registrations survive restarts (SQLite), but active WebSocket slots do not.
- **Link codes are in-memory**: `createLinkCode`/`getLinkCode` in `store.ts`
  uses a `Map`, so link codes are lost on API restart.
