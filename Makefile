SHELL := /bin/bash
.SHELLFLAGS := -l -c

PNPM := npx --yes pnpm@10.12.4
WEB_API_URL ?= https://ponte.appsdirect.com.br/api
STAGING_API_URL ?= https://staging.ponte.appsdirect.com.br/api
DESKTOP_API_URL ?= http://localhost:3001
SERVER_HOST := 163.176.48.76
SERVER := ubuntu@$(SERVER_HOST)
SERVER_DIR := /srv/ponte

.PHONY: dev api desktop desktop-staging mobile install build-android build-ios build-android-prod build-ios-prod docker-build docker-up docker-down build-web build-web-prod build-web-staging docker-web sync sync-web sync-web-prod build-desktop-mac build-desktop-linux build-desktop-win build-desktop-mac-staging build-desktop-linux-staging build-desktop-win-staging _setup-electron _setup-sqlite

# Install all workspace dependencies and build native modules
install:
	$(PNPM) install
	$(MAKE) _setup-sqlite
	$(MAKE) _setup-electron

# Build better-sqlite3 native bindings via node-gyp
_setup-sqlite:
	@if [ ! -f node_modules/.pnpm/better-sqlite3@*/node_modules/better-sqlite3/build/Release/better_sqlite3.node ]; then \
		echo "Building better-sqlite3 native module..."; \
		cd node_modules/.pnpm/better-sqlite3@*/node_modules/better-sqlite3 && npx --yes node-gyp rebuild; \
	fi

# Extract the Electron binary from the cached zip if path.txt is missing
_setup-electron:
	@ELECTRON_DIR=$$(echo node_modules/.pnpm/electron@*/node_modules/electron) && \
	if [ ! -f "$$ELECTRON_DIR/path.txt" ]; then \
		echo "Extracting Electron binary..."; \
		ZIP=$$(find ~/.cache/electron -name "electron-v*.zip" | head -1) && \
		unzip -q -o "$$ZIP" -d "$$ELECTRON_DIR/dist" && \
		chmod +x "$$ELECTRON_DIR/dist/electron" && \
		printf "electron" > "$$ELECTRON_DIR/path.txt" && \
		echo "Electron ready."; \
	fi

# Start all services: shared watcher, API, and desktop app
dev: _check-modules
	PONTE_API_URL=http://localhost:3001 $(PNPM) dev

# API server + shared watcher
api: _check-modules
	$(PNPM) turbo dev --filter=@ponte/shared --filter=@ponte/api

# Desktop Electron app + shared watcher (override: make desktop DESKTOP_API_URL=http://1.2.3.4/api)
desktop: _check-modules
	PONTE_API_URL=$(DESKTOP_API_URL) $(PNPM) turbo dev --filter=@ponte/shared --filter=@ponte/desktop

# Desktop pointing at the staging server (no URL arg needed)
desktop-staging: _check-modules
	PONTE_API_URL=$(STAGING_API_URL) $(PNPM) turbo dev --filter=@ponte/shared --filter=@ponte/desktop

# Mobile Expo app (interactive — choose platform at the prompt)
mobile: _check-modules
	$(PNPM) --filter @ponte/mobile start

# Export Expo web build to apps/mobile/dist/ (local API URL)
build-web:
	EXPO_PUBLIC_API_URL=http://localhost:3001 \
		$(PNPM) --filter @ponte/mobile exec expo export --platform web --clear

# Export Expo web build pointing at the production API (override: make build-web-prod WEB_API_URL=https://other.example.com)
build-web-prod:
	EXPO_PUBLIC_API_URL=$(WEB_API_URL) \
		$(PNPM) --filter @ponte/mobile exec expo export --platform web --clear

# Export Expo web build pointing at the staging server API (override: make build-web-staging STAGING_API_URL=https://other.example.com/api)
build-web-staging:
	EXPO_PUBLIC_API_URL=$(STAGING_API_URL) \
		$(PNPM) --filter @ponte/mobile exec expo export --platform web --clear

# Rsync the staging web build to the server (run after build-web-staging)
sync-web:
	rsync -avz --delete apps/mobile/dist/ $(SERVER):$(SERVER_DIR)/web-dist/staging/

# Rsync the production web build to the server (run after build-web-prod)
sync-web-prod:
	rsync -avz --delete apps/mobile/dist/ $(SERVER):$(SERVER_DIR)/web-dist/prod/

# Build the web Docker image (bakes in the local API URL for testing)
docker-web:
	docker build -f Dockerfile.web -t ponte-web .

# Build the API Docker image
docker-build:
	docker build -t ponte-api .

# Start both services via Docker Compose (rebuilds images)
docker-up:
	docker compose up --build -d

# Rebuild and restart only the web container
docker-up-web:
	docker compose up --build -d web

# Rebuild and restart only the API container
docker-up-api:
	docker compose up --build -d api

# Stop and remove containers (data volume is preserved)
docker-down:
	docker compose down

# Android APK for internal beta (sideload or share via EAS link)
build-android:
	$(PNPM) --filter @ponte/mobile exec eas build --platform android --profile preview

# Android AAB for Play Store submission
build-android-prod:
	$(PNPM) --filter @ponte/mobile exec eas build --platform android --profile production

# iOS archive for TestFlight internal testing
build-ios:
	$(PNPM) --filter @ponte/mobile exec eas build --platform ios --profile preview

# iOS archive for App Store submission
build-ios-prod:
	$(PNPM) --filter @ponte/mobile exec eas build --platform ios --profile production

# Build desktop installers — output lands in apps/desktop/release/ (prod) or release-staging/ (staging)
# PONTE_API_URL is baked into the binary at build time.
# macOS (.dmg) and Linux (.AppImage) can be built on a Mac.
# Windows (.exe) must be built on Windows or in CI — node-pty can't cross-compile.
# Staging builds use a distinct appId and name so both can coexist on the same machine.
build-desktop-mac:
	PONTE_API_URL=$(WEB_API_URL) $(PNPM) --filter @ponte/desktop run dist:mac

build-desktop-linux:
	PONTE_API_URL=$(WEB_API_URL) $(PNPM) --filter @ponte/desktop run dist:linux

build-desktop-win:
	PONTE_API_URL=$(WEB_API_URL) $(PNPM) --filter @ponte/desktop run dist:win

build-desktop-mac-staging:
	PONTE_API_URL=$(STAGING_API_URL) $(PNPM) --filter @ponte/desktop run dist:mac-staging

build-desktop-linux-staging:
	PONTE_API_URL=$(STAGING_API_URL) $(PNPM) --filter @ponte/desktop run dist:linux-staging

build-desktop-win-staging:
	PONTE_API_URL=$(STAGING_API_URL) $(PNPM) --filter @ponte/desktop run dist:win-staging

# Sync source to the production server (skips node_modules, dist, and desktop app)
sync:
	rsync -avz --delete \
		--exclude node_modules \
		--exclude .git \
		--exclude dist \
		--exclude out \
		--exclude .turbo \
		--exclude apps/desktop \
		--exclude apps/mobile/.expo \
		--exclude apps/mobile/android \
		--exclude apps/mobile/ios \
		. $(SERVER):$(SERVER_DIR)

# Internal: warn if dependencies look uninstalled
.PHONY: _check-modules
_check-modules:
	@if [ ! -f node_modules/.modules.yaml ]; then \
		echo "⚠️  Dependencies not installed. Run: make install"; \
		exit 1; \
	fi
