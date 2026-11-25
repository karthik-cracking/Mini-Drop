# Mini-Drop

A fast, lightweight, edge-docked Windows clipboard shelf and productivity utility — built with Electron, React, and TypeScript.

[![Discord](https://img.shields.io/badge/Discord-Join%20Community-5865F2?logo=discord&logoColor=white)](https://discord.gg/7Tb7MzWuqQ)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](./LICENSE)

---

## Community & Support

Have a bug, feature request, or question?
* **Join our Discord**: **[https://discord.gg/7Tb7MzWuqQ](https://discord.gg/7Tb7MzWuqQ)** — share issues, screenshots, and suggestions directly with us!
* **GitHub Issues**: **[Report an Issue](https://github.com/karthik-cracking/Mini-Drop/issues/new/choose)**

---

## Credits & Attribution

Mini-Drop is a modified, enhanced fork of **[Edge-Drop](https://github.com/Deepender25/Edge-Drop)** by **Deepender25**, originally licensed under the **Apache License 2.0**.  
All original copyright notices and the Apache 2.0 license are preserved in [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE).

---

## What Mini-Drop Improves & Adds

- **Instant Region & Fullscreen Screenshots (`Alt+Shift+S` / `Alt+Shift+F`)**
  - Pre-warmed standby snipping overlay and in-memory freeze streaming for near-instant reaction.
  - Multi-display cursor-aware capture.
  - **Quick-Action Toolbar** on selection: **Arrow**, **Box**, **Blur / Redact**, **Undo (`Ctrl+Z`)**, **OCR**, **Pin to Screen** (always-on-top floating reference window), **Copy**, and **Save**.
  - Auto-save region toggle and configurable PC save folder (defaults to `Pictures\Mini Captures`).
- **Offline Windows OCR (`Copy Text (OCR)`)**
  - Extracts text from any screenshot or image card completely offline using Windows' built-in `Windows.Media.Ocr` API (zero cloud calls), and copies it straight to your clipboard.
- **Wireless Device Battery Monitor**
  - Displays live battery percentage, color-coded status (green >50%, yellow <50%, red <20%), and charging indicator for connected wireless mice, keyboards, and headsets.
  - Includes a **30-minute idle/sleep grace cache** so sleeping peripherals don't flicker, plus a **one-time Low-Battery Toast Alert** when a device drops to ≤15%.
- **Local Encrypted Backup & Restore (`.minidrop`)**
  - Export pinned items, notes, and images (or full history) into a single passphrase-protected **AES-256-GCM** encrypted `.minidrop` file and import it on any PC.
- **Rebranded Visual Identity & Onboarding**
  - Custom **Mini-Drop** app/tray/copy-indicator icons, liquid-glass `"minidrop"` onboarding intro, interactive demos for new features, and an NSIS Finish-page focus fix for Windows 10/11.

---

## Download

Grab the latest Windows installer (`Mini-Drop-Setup-0.4.0.exe`) from the **[Releases](https://github.com/karthik-cracking/Mini-Drop/releases)** page.

---

## Development

```bash
# Install dependencies
npm install

# Run in development mode
npm run dev

# Typecheck & run unit tests
npm run typecheck
npm test

# Build Windows installer (dist/Mini-Drop-Setup-<version>.exe)
npm run build:win
```

---

## License

Licensed under the **Apache License 2.0**. See [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE) for full details and attribution.
