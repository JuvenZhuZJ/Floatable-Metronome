# Floatable Metronome

A lightweight, Windows-native floating metronome built with **Tauri v2 (Rust + WebView2 + TypeScript)** inspired by the Soundbrenner web metronome, designed to float cleanly over DAWs, sheet music, YouTube, and practice tools.

## Features

- **Full Soundbrenner Web Parity**:
  - **1–800 BPM** with `-`/`+` hold steppers, direct inline editing, circular rotary jog wheel, mouse-wheel scroll (`Shift+wheel` for ±10), dynamic Italian tempo markings (`Larghissimo` → `Prestissimo`), and Tap Tempo.
  - **Time Signatures**: `1`–`18` beats with `/4` default plus `/2`, `/8`, and `/16` denominators.
  - **Subdivisions & Swing**: `No subdivision` through `Divide by 7`, plus `50%–75%` swing feel.
  - **LED Dot-Matrix Accent Pads**: Individual pads per beat cycling `Low → Medium → High → Muted`, with teal active-beat flash.
  - **All 21 Click/Percussion Sounds** procedurally synthesized offline across 3 independent accent channels (`Woodblock`, `Shaker & tambourine`, `Digital`, `Cowbell`, `Voice count`, `Small toad`, `Scandal`, `Knight`, `Klopfgeist`, `Kick`, `Snare`, `Hi-hat`, `Tom`, `Cymbal`, `Grave`, `Relleno`, `Slap 1`, `Slap 2`, `Escobilla`, `JR cowbell`, `JR tick`), each with `0–100%` volume slider + **custom WAV/OGG/MP3 sample upload**.
  - **Visual & Practice Modes**: Start count-in, Pendulum mode (smooth teal light beam sweeping across the LED bar), Flash accent markers, Flash screen, Flash numbers, Light/Dark/System themes, and all **13 UI languages**.
- **Windows Floating & Pro Desktop Features**:
  - Frameless draggable hardware chassis with **Always-on-Top** pin toggle.
  - **Mini-bar mode** (`420×108`) collapsing to BPM, Play/Pause, Tap, and live LED beat strip.
  - **Native Win32 Opacity slider** (`30%–100%`) and **Click-through Ghost Mode**.
  - **Full-monitor Flash Screen overlay** (transparent click-through overlay window).
  - **Global Hotkeys** (`Ctrl+Alt+Space` Play/Pause, `Ctrl+Alt+T` Tap, `Ctrl+Alt+↑/↓` BPM ±1, `Ctrl+Alt+M` Mini bar, `Ctrl+Alt+G` Ghost mode) and **System Tray** controls.
  - **Speed Trainer** (incremental BPM every N bars) and **Presets / Setlists**, persisted automatically.

## Running & Building on Windows

### Prerequisites
- [Node.js 20+](https://nodejs.org/)
- [Rust (rustup)](https://rustup.rs/)
- Windows 10/11 (WebView2 is pre-installed on Windows 11 and modern Windows 10)

### Development
```bash
npm install
npm run tauri dev
```

### Build Windows `.exe` / `.msi`
```bash
npm run tauri build
```
The compiled executable and installers will be generated under `src-tauri/target/release/` (or automatically built via the included GitHub Actions workflow `.github/workflows/build-windows.yml`).
