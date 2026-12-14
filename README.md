# Vesper Player Desktop

Cross-platform desktop movie & series streaming and download application (Windows, macOS, Linux) powered by the `kas021/Synthetiq-Modules` modular content source.

## Tech stack
- Electron + React + TypeScript + Vite
- hls.js for HLS playback
- electron-store for persistent settings/history/downloads
- adm-zip for module package extraction
- Node crypto for SHA-256 verification

## Project structure
```
app/
  src/main/          # Electron main process, IPC, services (modules, downloads, storage)
  src/preload/       # contextBridge API
  src/renderer/      # React UI
  src/shared/        # shared types
```

## Setup
```bash
cd app
npm install
```

## Run (dev)
```bash
cd app
npm run dev
```

## Build
```bash
cd app
npm run build
```

## Typecheck
```bash
cd app
npm run typecheck
```

## Notes
- Module packages are downloaded from the configured repository, verified against SHA256SUMS, extracted and executed in an isolated VM sandbox (fetchv2 shim). A failing module never crashes the app.
- Downloads persist across restarts; partial files resume via HTTP Range.
- Quality ladder starts at 320p and scales upward; smart fallback picks closest available quality.
