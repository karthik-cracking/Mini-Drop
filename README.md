<p align="center">
  <img src=".github/readme/banner.gif" alt="minidrop, written in liquid glass" width="100%" />
</p>

<h1 align="center">Mini-Drop</h1>

<p align="center">
  <b>A smart clipboard, screenshot studio, OCR & privacy shelf on the edge of your screen.</b><br/>
  Move your pointer to any edge — capture clips, redact secrets in screenshots, extract text offline, monitor wireless gear battery, and hide it all from streams with one toggle.<br/>
  <sub>Press <kbd>Alt</kbd> + <kbd>C</kbd> to toggle &nbsp;·&nbsp; <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>S</kbd> to snip &nbsp;·&nbsp; <a href="https://discord.gg/7Tb7MzWuqQ">Join Discord</a></sub>
</p>

<p align="center">
  <a href="https://github.com/karthik-cracking/Mini-Drop/releases/latest"><img src="https://img.shields.io/github/v/release/karthik-cracking/Mini-Drop?label=Download%20Latest&style=for-the-badge&labelColor=0c1ea8&color=2563eb" alt="Download Latest Release"></a>
  &nbsp;
  <a href="https://discord.gg/7Tb7MzWuqQ"><img src="https://img.shields.io/badge/Discord-Join%20Community-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="Join Discord"></a>
  &nbsp;
  <a href="https://buymeacoffee.com/karthikcracking"><img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-Support-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Buy Me a Coffee"></a>
</p>

<p align="center">
  <a href="#-download">Download</a> &nbsp;·&nbsp;
  <a href="#-whats-new--enhanced-in-mini-drop">What's New</a> &nbsp;·&nbsp;
  <a href="#-demos">Live UI Demos</a> &nbsp;·&nbsp;
  <a href="#-features">All Features</a> &nbsp;·&nbsp;
  <a href="#-privacy--security">Privacy & Security</a> &nbsp;·&nbsp;
  <a href="#-credits--attribution">Credits</a> &nbsp;·&nbsp;
  <a href="#-build-from-source">Build</a>
</p>

<p align="center">
  <a href="https://github.com/karthik-cracking/Mini-Drop/releases"><img alt="GitHub Release" src="https://img.shields.io/github/v/release/karthik-cracking/Mini-Drop?style=flat-square&labelColor=0c1ea8&color=3c5cec"></a>
  <a href="https://github.com/karthik-cracking/Mini-Drop/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/karthik-cracking/Mini-Drop/total?style=flat-square&labelColor=0c1ea8&color=3c5cec"></a>
  <a href="https://github.com/karthik-cracking/Mini-Drop/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/karthik-cracking/Mini-Drop?style=flat-square&labelColor=0c1ea8&color=3c5cec"></a>
  <a href="./LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache%202.0-3c5cec?style=flat-square&labelColor=0c1ea8"></a>
  <img alt="Platform: Windows 10 and 11" src="https://img.shields.io/badge/platform-Windows%2010%20%2F%2011%20(x64)-3c5cec?style=flat-square&labelColor=0c1ea8">
</p>

> [!NOTE]
> Mini-Drop is an independent open-source fork of [Edge-Drop](https://github.com/Deepender25/Edge-Drop) by Deepender25, distributed under the Apache License 2.0. It is not affiliated with or endorsed by Microsoft.

---

## Why Mini-Drop

Standard Windows `Win+V` breaks your flow: it hijacks focus, has no screenshot editor, no OCR, no stream-hiding mode, no portable encrypted backups, and no quick-drop shelf. **Mini-Drop** stays docked silently on the edge of your display until your cursor touches it.

<table>
  <tr>
    <td width="25%" align="center" valign="top">
      <br/><b>1. Copy or Drag In</b><br/>
      <sub>Text, links, images, HEX colors, and huge files capture in milliseconds — or drop them onto the curved edge zone.</sub><br/><br/>
    </td>
    <td width="25%" align="center" valign="top">
      <br/><b>2. Point at Any Edge</b><br/>
      <sub>Hover left, top, or right on any monitor — or hit <kbd>Alt</kbd>+<kbd>C</kbd>. Never steals focus from your active app.</sub><br/><br/>
    </td>
    <td width="25%" align="center" valign="top">
      <br/><b>3. Snip, Blur & OCR</b><br/>
      <sub>Freeze screen (<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>), blur keys, draw arrows, pin floating refs, or extract text 100% locally.</sub><br/><br/>
    </td>
    <td width="25%" align="center" valign="top">
      <br/><b>4. Stream-Safe & Encrypted</b><br/>
      <sub>Enable <b>Stream Proof</b> to vanish from OBS/Discord captures, and export AES-256 <code>.minidrop</code> backups.</sub><br/><br/>
    </td>
  </tr>
</table>

---

## What's New & Enhanced in Mini-Drop

Built on top of Edge-Drop v0.4.0's curved glass UI, Mini-Drop adds a full capture, OCR, privacy, and hardware suite:

- **QR Code Wi-Fi Phone ↔ PC Transfer (`v0.4.2`):** Click the **QR** button in the header (or right-click any card → **Send to Phone (QR)**) to spin up an encrypted-token local Wi-Fi transfer session — scan from your phone to upload multiple files/photos straight onto the shelf or send any text, link, image, or file back to your phone with zero cloud servers or cables.
- **Stream Proof Privacy (`v0.4.1`):** Toggle **Stream Proof** in **Settings → Behaviour** to apply Windows `WDA_EXCLUDEFROMCAPTURE` across the shelf, settings, snipping overlay, and pinned windows — staying 100% visible on your monitor while hidden from OBS, Discord screen share, Zoom, Teams, and screen recorders.
- **0ms Screenshot Studio (<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> / <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>):** Pre-warmed standby overlay with in-memory freeze streaming, cursor-aware multi-monitor capture, and a floating quick-action toolbar (**Arrow**, **Box**, **Blur / Redact**, **Undo**, **OCR**, **Pin to Screen**, **Copy**, **Save**).
- **100% Offline Windows OCR:** Right-click any image card → **Copy Text (OCR)** (or click **OCR** inside the snipping toolbar) using native `Windows.Media.Ocr` — zero cloud requests.
- **Wireless Gear Battery & Low-Battery Alert:** Live shelf pills showing battery `%`, color health (>50% green, 20–50% amber, <20% red), and charging status for wireless mice, keyboards, and headsets — backed by a 30-minute sleep-grace cache and a one-time **≤15% Low-Battery Toast Alert**.
- **Portable AES-256-GCM Backup (`.minidrop`):** Export pinned items or your entire clipboard vault (with images and notes) encrypted with your passphrase and restore effortlessly on any PC.
- **NSIS Installer Polish:** Updated Mini-Drop icon branding and Finish-page foreground focus fix ([installer.nsh](./resources/installer.nsh)).

---

## Demos

<p align="center">
  <b>Dock Left, Top, or Right — Opens on Hover</b><br/>
  <sub>Move your pointer to the screen edge (or press <kbd>Alt</kbd>+<kbd>C</kbd>) on any monitor; closes cleanly when you leave.</sub><br/><br/>
  <img src=".github/readme/open-positions.gif" alt="Opening Mini-Drop shelf across left, top and right edges" width="88%" />
</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <b>Copy Flare (<code>Ctrl+C</code>) & Drop Zone</b><br/>
      <sub>Custom <b>M</b> copy indicator flares on every capture; drag files, images, links, or text straight into <i>Drop to save</i>.</sub><br/><br/>
      <img src=".github/readme/copy-drop.gif" width="100%" alt="Copy flare indicator and Drop to save zone" />
    </td>
    <td width="50%" align="center" valign="top">
      <b>Smart Stacks, Colors & Instant Search</b><br/>
      <sub>Merge up to 10 items into one stack, inspect HEX/RGB/HSL swatches, filter by type, and search across notes.</sub><br/><br/>
      <img src=".github/readme/stacks-search.gif" width="100%" alt="Expanding smart stacks, search filters and color cards" />
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <b>0ms Snip & Annotate + Pin to Screen</b><br/>
      <sub>Hit <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>, blur secrets, draw arrows or boxes, and pin Always-on-Top reference captures.</sub><br/><br/>
      <img src=".github/readme/snip-studio.gif" width="100%" alt="Region snipping studio with Blur, Arrow, Box and Pin tools" />
    </td>
    <td width="50%" align="center" valign="top">
      <b>100% Offline Windows OCR</b><br/>
      <sub>Right-click any screenshot or image card and pick <b>Copy Text (OCR)</b> — extracted locally with zero uploads.</sub><br/><br/>
      <img src=".github/readme/ocr-extract.gif" width="100%" alt="Right-click CardMenu Copy Text OCR extraction" />
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <b>Wireless Gear Battery & AES-256 Vault</b><br/>
      <sub>Live peripheral percentages, ≤15% low-battery alerts, and encrypted <code>.minidrop</code> backups in Settings.</sub><br/><br/>
      <img src=".github/readme/battery-backup.gif" width="100%" alt="Wireless battery bar, low-battery alert and AES-256 encrypted backup" />
    </td>
    <td width="50%" align="center" valign="top">
      <b>Stream Proof Mode (<code>v0.4.1</code>)</b><br/>
      <sub>Flip <b>Stream Proof</b> on in Settings so OBS, Discord, Zoom, and screen capture tools cannot see Mini-Drop.</sub><br/><br/>
      <img src=".github/readme/stream-proof.gif" width="100%" alt="Stream Proof toggle hiding Mini-Drop from OBS and screen recording" />
    </td>
  </tr>
</table>

---

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <b>The Edge Shelf</b>
      <ul>
        <li>Dock on the <b>Left</b>, <b>Top</b>, or <b>Right</b> edge of any connected display with multi-monitor geometry persistence.</li>
        <li>Never steals OS keyboard focus — clicking a card pastes straight into your active app.</li>
        <li>Customizable trigger zone height, 1–7 px edge thickness, <b>Open Delay</b> (0–1000 ms), or hotkey-only mode (<kbd>Alt</kbd>+<kbd>C</kbd>).</li>
        <li><b>Fullscreen Game Protection:</b> automatically disables edge-hover triggers during fullscreen games, videos, and presentations.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <b>Universal Capture & Smart Stacks</b>
      <ul>
        <li>Captures <b>text & rich HTML</b> (plus <i>Paste as plain text</i>), <b>URLs</b>, <b>images & screenshots</b>, <b>files/folders of any size</b>, <b>spreadsheet tables</b>, <b>code</b>, and <b>HEX/RGB/HSL color swatches</b>.</li>
        <li><b>Smart Stacks:</b> drag cards together (up to 10 files/images per stack) to keep workspaces tidy; pull any single item back to split.</li>
        <li>Add searchable <b>notes</b> (auto-protected from auto-delete & clear), <b>pin</b> favorites, or browse the built-in <b>Emoji Picker</b>.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>Screenshot Studio & Offline OCR</b>
      <ul>
        <li><kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> launches a pre-warmed region selector on the cursor's display; <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> snaps fullscreen immediately.</li>
        <li>Floating toolbar: <b>Arrow</b>, <b>Highlight Box</b>, <b>Blur / Redact</b>, <b>Undo</b> (<kbd>Ctrl</kbd>+<kbd>Z</kbd>), <b>OCR</b>, <b>Pin Always-on-Top</b>, <b>Copy</b>, and <b>Save</b>.</li>
        <li>Saves PNGs to your configured folder (defaults to <code>Pictures\Mini Captures</code>) with optional instant auto-save on release.</li>
        <li>Local Windows WinRT OCR works from both the snip toolbar and card right-click menu.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <b>Privacy, Hardware & Localization</b>
      <ul>
        <li><b>Stream Proof:</b> excludes shelf, settings, snipping overlay, and pinned captures from screen capture APIs.</li>
        <li><b>AES-256-GCM Encrypted Backups:</b> Scrypt KDF passphrase-protected <code>.minidrop</code> archives.</li>
        <li><b>Wireless Battery Monitor:</b> live status for HID/Bluetooth mice, keyboards, and headsets + low-battery notifications.</li>
        <li><b>31 Languages</b> including full RTL layouts (Arabic, Hebrew, Persian), adjustable text size, 4 copy flare styles, and tactile synthesized UI sounds.</li>
      </ul>
    </td>
  </tr>
</table>

---

## Privacy & Security

- **100% Offline Data & OCR:** Zero telemetry, zero analytics, zero cloud servers. Even OCR runs locally via Windows' built-in WinRT OCR engine.
- **At-Rest OS Encryption:** Clipboard history is encrypted on disk using Chromium `safeStorage` (Windows DPAPI) with atomic writes and corrupted-index recovery backups.
- **Portable Vault Encryption:** `.minidrop` exports use **AES-256-GCM** with random salt + **Scrypt** key derivation so your snippets move safely across machines.
- **Stream Proof Protection:** Enabling **Stream Proof** sets `BrowserWindow.setContentProtection(true)` (`WDA_EXCLUDEFROMCAPTURE` on Windows 10 2004+ / Windows 11).
- **Incognito & Auto-Purge:** One-click Incognito mode pauses capture; configurable auto-delete timers (`1h`, `6h`, `24h`, `7d`) and `Clear unpinned on restart`.

---

## Download

**Windows 10 & Windows 11 (64-bit):**

1. Download **`Mini-Drop-Setup-0.4.5.exe`** from the **[GitHub Releases](https://github.com/karthik-cracking/Mini-Drop/releases/latest)** page.
2. Run the installer and follow the setup wizard (supports automatic GitHub update checks: *Automatic*, *Notify me*, or *Off*).

> [!NOTE]
> The installer is currently unsigned, so Windows SmartScreen may show a prompt on first launch — click **More info → Run anyway** to install.

---

## Community & Support

Have a bug report, feature idea, or question?
- **Discord Community:** **[discord.gg/7Tb7MzWuqQ](https://discord.gg/7Tb7MzWuqQ)** — share issues, screenshots, and suggestions directly with us!
- **GitHub Issues:** **[Open an Issue](https://github.com/karthik-cracking/Mini-Drop/issues/new/choose)**
- **Support Development:** **[Buy Me a Coffee](https://buymeacoffee.com/karthikcracking)**

---

## Credits & Attribution

Mini-Drop is a modified, enhanced derivative fork of **[Edge-Drop](https://github.com/Deepender25/Edge-Drop)** created by **Deepender25** and originally distributed under the **Apache License 2.0**.  
All original copyright notices, Apache-2.0 license terms, and a detailed list of Mini-Drop additions are preserved in [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE).

---

## Build from Source

```bash
# 1. Clone the repository
git clone https://github.com/karthik-cracking/Mini-Drop.git
cd Mini-Drop

# 2. Install dependencies
npm install

# 3. Start development server
npm run dev

# 4. Run typecheck & full unit test suite
npm run typecheck
npm test

# 5. Build Windows NSIS installer (dist/Mini-Drop-Setup-<version>.exe)
npm run build:win
```

<details>
<summary><b>Project Structure & Tech Stack</b></summary>

```text
Mini-Drop/
├─ shared/                IPC contracts, Settings schema, TypeScript domain types
├─ electron/
│  ├─ main/               Window management, contentProtection (Stream Proof),
│  │                      screenshot studio, WinRT OCR, wireless battery, AES backup
│  ├─ clipboard/          OS clipboard watcher & format detection
│  ├─ store/              DPAPI-encrypted ItemStore, atomic saves & settings
│  └─ preload/            Typed contextBridge API
├─ src/
│  ├─ components/         Curved Panel, Header, Cards, Preview, CardMenu, SnippingOverlay, Settings
│  ├─ onboarding/         Liquid-glass "minidrop" intro & interactive app tour
│  ├─ i18n/               31 languages + RTL layouts
│  └─ store/              Zustand state management
├─ resources/             Icons, file-kind SVGs, NSIS installer script, BatteryHub helpers
└─ tests/                 Vitest unit test suite (925+ tests)
```

**Stack:** Electron 45 · React 18 · TypeScript 5.9 · Vite 5 (`electron-vite`) · Zustand · Framer Motion · `koffi` (Win32) · `@resvg/resvg-js` · `electron-updater` · Vitest

</details>

---

## License

Licensed under the **Apache License 2.0**. Commercial and non-commercial use, modification, and distribution are permitted with attribution — see [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE).
