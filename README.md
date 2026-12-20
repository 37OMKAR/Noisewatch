<div align="center">
  <img src="docs/store-assets/icon-512x512.png" alt="NoiseWatch Logo" width="112" height="112" />
  <h1>NoiseWatch Evidence Recorder</h1>
  <p><strong>Community ambient noise monitor, timestamped video evidence recorder &amp; live multistreaming app.</strong></p>
  <p>
    <a href="https://37omkar.github.io/Noisewatch/"><strong>Live Web App</strong></a> ·
    <a href="https://37omkar.github.io/Noisewatch/privacy-policy.html">Privacy Policy</a> ·
    <a href="#android-app-capacitor--google-play-store">Android App (Capacitor)</a>
  </p>
</div>

<p align="center">
  <img src="docs/store-assets/feature-graphic-1024x500.png" alt="NoiseWatch Feature Graphic" width="100%" />
</p>

---

## Introduction & The Problem We Are Solving

Noise pollution is one of the most common yet hardest-to-prove civic issues in dense urban neighbourhoods — late-night loudspeakers, unpermitted construction, heavy honking, and generator noise near homes, hospitals, and schools.

When residents try to report violations to local authorities, housing societies, or police, they usually run into **three gaps**:

1. **Ordinary phone videos lack proof.** A clip recorded on a normal camera app doesn't show the **decibel level**, **legal limit**, **exact time**, or **location** on the frame itself.
2. **Standalone sound meter apps lack context.** A screenshot of a dB number doesn't prove *what* made the noise, *where* it came from, or *how long* it exceeded the legal threshold.
3. **Manual documentation is messy.** Trying to record video, check a separate dB app, note the time, and look up CPCB day/night limits at 11:30 PM is frustrating and error-prone.

**NoiseWatch Evidence Recorder solves this in one screen.** It combines live camera video, real-time approximate decibel monitoring, a rolling 30-second graph, CPCB/Mumbai day & night legal limits, a burned-in mini-map location window, and automatic violation alerts directly onto every recorded frame — plus a downloadable `.txt` incident report and optional live multistreaming for community awareness.

> **Community Purpose:** NoiseWatch is a free, open, privacy-first community utility built to help residents document ambient noise issues clearly, responsibly, and without accounts, ads, or backend tracking.

---

## Live Demo Video

Recorded directly using **NoiseWatch Evidence Recorder** with the burned-in date/time, mini-map, live dB meter, violation alert, and 30-second sound graph:

<p align="center">
  <a href="https://github.com/37OMKAR/Noisewatch/blob/main/docs/demo/noisewatch-demo.mp4">
    <img src="docs/screenshots/landscape-overlay.png" alt="Watch NoiseWatch Demo Video" width="100%" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/37OMKAR/Noisewatch/blob/main/docs/demo/noisewatch-demo.mp4">
    <strong>▶ Watch / Download Demo Video (MP4 — 14.1 MB)</strong>
  </a>
</p>

---

## Screenshots

### Desktop — Material Design 3 Expressive UI
![Desktop Material 3 UI](docs/screenshots/desktop-m3-ui.png)

### Mobile (`390 × 844`) — Tabbed M3 Interface (`Zones` & `Map`)
<p align="center">
  <img src="docs/screenshots/mobile-m3-zones.png" alt="Mobile Zones Tab" width="44%" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/mobile-m3-map.png" alt="Mobile Map Tab" width="44%" />
</p>

### Burned-In Overlays — Landscape (`16:9`) & Vertical (`9:16`)
![Landscape 16:9 Overlay](docs/screenshots/landscape-overlay.png)

<p align="center">
  <img src="docs/screenshots/vertical-overlay.png" alt="Vertical 9:16 Overlay" width="42%" />
</p>

### In-App Go Live (Multistream) Panel
![Go Live Multistream Panel](docs/screenshots/go-live-panel.png)

---

## Key Features

### 1. Material Design 3 Expressive UI & Dynamic Color
- Built with **26+ accessible Material Design 3 dark color roles** (`--md-sys-color-*`) mapped cleanly across every component.
- **Typography:** Variable **`Roboto Flex`**, **`Noto Sans`**, and **`JetBrains Mono`** for crisp numeric dB readouts.
- **Material You Dynamic Theme Swatches:** Switch instantly between **Google Blue**, **Community Emerald**, **Solar Amber**, **Signal Coral**, and **Studio Violet** (persisted in `localStorage`).
- **Shape-Morph Motion Physics:** Spring transitions (`cubic-bezier(0.34, 1.56, 0.64, 1)`) morph buttons from pills to rounded squircles on press.
- **Mobile-First Tabbed Controls:** Compact `Zones | Map | Live | Log` navigation tabs keep mobile screens clean and prevent button text overflow.

### 2. Camera Controls (Uncropped Fit/Fill & Live Zoom)
- **`Cam: Fit` / `Cam: Fill` Toggle:** Defaults to **Fit** so your phone's full wide-angle camera frame is shown without digital cropping.
- **Camera Zoom Slider (`1.0×` – `3.0×`):** Uses native hardware camera zoom (`applyConstraints({ zoom })`) when supported, with smooth digital zoom fallback on every device and a one-tap `1×` reset.
- Requests natural uncropped sensor resolution and gracefully recovers camera, mic, and audio graph after **lock-screen / background resume**.
- Supports front/rear camera switching when multiple cameras are available.

### 3. Statutory Zone Limits & Time Rules (CPCB / Mumbai)
- Built-in statutory limit presets:
  - **Residential:** Day `55 dB` | Night `45 dB` *(default)*
  - **Silence Zone:** Day `50 dB` | Night `40 dB`
  - **Commercial:** Day `65 dB` | Night `55 dB`
  - **Custom Threshold:** Slider from `30 dB` to `110 dB`
- Automatically detects **Daytime (`06:00 – 22:00`)** and **Nighttime (`22:00 – 06:00`)** using local time, with a manual `Auto` / `Day` / `Night` override toggle.
- **Calibration Offset** slider (`-20 dB` to `+20 dB`) with one-click reset to align readings against a reference decibel meter.

### 4. Real-Time Audio Processing (Web Audio API)
- Captures raw microphone audio (echo cancellation, noise suppression, and auto-gain control disabled for cleaner RMS levels).
- Computes live approximate RMS decibel levels via `AudioContext` + `AnalyserNode` (`fftSize = 2048`).
- Maintains a rolling **30-second history buffer** for the live graph and tracks session peak dB, total violation duration, and individual violation events.

### 5. Interactive Map Picker & Burned-In Mini-Map Window (No GPS Required)
- **Live as-you-type autocomplete** powered by **Photon (Komoot)** with typo tolerance, proximity biasing near the map center, automatic **Nominatim** fallback, and direct `lat, lon` pasting.
- Click anywhere on the interactive **Leaflet** map or **drag the pin** to set the exact location — no GPS permission required. Optional **Use My GPS** button jumps the map to your current device location.
- Renders a **CORS-safe small mini-map window** (OpenStreetMap tiles with Esri World Street Map fallback and offline grid fallback) with a pulsing red pin directly on the **left-hand side of the recorded video**.
- Selectable upper-left overlay modes:
  - `Mini-Map + Address + Coords` *(default)*
  - `Mini-Map + Address`
  - `Address + Coords (No Map)`
  - `Coordinates Only`
  - `Hidden (Date & Time Only)`
- Optional **Location Label Override** for specific building, society, or gate names.
- Optional **Google Maps Geocoding API Key** setting (stored locally in `localStorage` only) for exact neighbourhood, building, and pincode names (free up to 10,000 requests/month), with automatic fallback to free OpenStreetMap / Photon.

### 6. Dual-Orientation HTML5 Canvas Compositing (`16:9` & `9:16`)
- Supports both **Landscape (`1280×720` / `1920×1080`)** and **Vertical (`720×1280` / `1080×1920`)** layouts with `Auto` / `16:9` / `9:16` controls and a one-tap toggle button.
- Every frame permanently embeds:
  - **Upper-Left:** Small mini-map window, live date (`DD-MM-YYYY`), time with seconds (`HH:MM:SS`), `DAY`/`NIGHT` badge, selected address/coordinates, and `REC` timer.
  - **Upper-Right (or stacked below in `9:16`):** Large bold dB readout, active zone limit, and flashing red `⚠ VIOLATION DETECTED` badge when exceeding limits.
  - **Violation Summary Banner:** Stamped above the graph whenever a violation occurs (peak dB, total violation duration, event count).
  - **Bottom Graph:** Semi-transparent 30-second scrolling line graph with a horizontal dashed red threshold line (green within limits, red when exceeding).
  - **Live Badge:** Pulsing `LIVE HH:MM:SS` indicator when broadcasting via Go Live.

### 7. Video Recording, Native Android Save/Share & Report Export
- Captures `canvas.captureStream(30)` combined with the live microphone audio track via `MediaRecorder` (`.mp4` when natively supported, otherwise `.webm`).
- **Start Recording** and **Stop & Save** buttons, plus **Auto-Record on Violation (>3s)** with a live countdown toast.
- On Android (Capacitor), uses **`@capacitor/filesystem`** + **`@capacitor/share`** to save/share recorded videos and `.txt` reports directly via the native Android sheet with **M3 Snackbar** status feedback.
- Incident **`.txt` summary report** includes date, start/end time, frame orientation/resolution, GPS/map coordinates, address, zone limit, calibration offset, peak/average dB, and exact start/end timestamps of every violation event.

### 8. In-App Go Live (Multistream) & Clean Broadcast Feed
- Built-in **Go Live (Multistream)** panel connects over local WebSocket (`ws://127.0.0.1:8766`) to [`stream_relay.py`](stream_relay.py), which encodes once to H.264/AAC FLV via **FFmpeg** and fans out simultaneously using the `tee` muxer (`onfail=ignore`).
- Supported destinations: **YouTube Live**, **Instagram Live** *(use `9:16`)*, **X (Twitter) Live**, **Facebook Live**, and **Custom RTMP / RTMPS**.
- **Clean Feed** button (or `?broadcast=1`) hides all UI chrome and displays only the full-screen canvas for **OBS Studio Browser Source**.
- Stream keys stay **in memory only** and are never saved or logged.

---

## Quick Start (Web)

### Option A: Use the Hosted Web App
Open **[https://37omkar.github.io/Noisewatch/](https://37omkar.github.io/Noisewatch/)** in Chrome, Edge, or Safari.

### Option B: Run Locally (Windows One-Click Launcher)
Double-click [`start_live_server.bat`](start_live_server.bat) to start both:
- Web app: **http://127.0.0.1:8765**
- Go Live relay: **ws://127.0.0.1:8766**

### Option C: Manual Terminal Start
```powershell
# 1. Start the web app server (required for camera/mic permissions)
python -m http.server 8765 --bind 127.0.0.1

# 2. (Optional) Start the Go Live RTMP/RTMPS relay in a second terminal
pip install websockets
python stream_relay.py
```

### Enabling Live Streaming (FFmpeg)
Install **FFmpeg** once and make sure it is available in `PATH`:
```powershell
# Windows
winget install Gyan.FFmpeg

# macOS
brew install ffmpeg

# Ubuntu / Debian
sudo apt install ffmpeg
```
Restart `stream_relay.py` — the **Go Live (Multistream)** badge will switch to **`Relay Ready`**.

---

## Android App (Capacitor / Google Play Store)

This repository includes a complete **Capacitor 7 Android** project (`com.noisewatch.recorder`, `minSdkVersion 24`, `targetSdkVersion 36`, `versionCode 6` / `1.0.5`) with:
- Preconfigured Camera, Microphone, and optional Location permissions
- `@capacitor/filesystem` + `@capacitor/share` for native Android video/report saving & sharing
- Updated minimalist Material 3 launcher icons across all densities (`mdpi`–`xxxhdpi`)
- Play Store-ready [`privacy-policy.html`](privacy-policy.html) and store assets in `docs/store-assets/`

```powershell
# 1. Install dependencies (one time)
npm install

# 2. Sync latest web assets (index.html, styles.css, app.js) to Android
npm run cap:sync

# 3. Open the project in Android Studio
npm run android:open
```

---

## Project Structure

```text
.
├── index.html                  # Single-page UI layout, M3 tabs, zoom bar & theme swatches
├── styles.css                  # M3 Expressive dark theme (26+ color roles, dynamic themes, spring morph)
├── app.js                      # Audio RMS meter, map picker, canvas HUD, zoom, recorder, Android share & relay client
├── privacy-policy.html         # Play Store-ready privacy policy page
├── package.json                # Capacitor dependencies & npm scripts
├── capacitor.config.json       # Capacitor app ID, name, and HTTPS WebView config
├── scripts/copy-web.mjs        # Copies frontend assets into www/ for Capacitor sync
├── android/                    # Native Android Studio project (Capacitor 7, API 24–36)
├── stream_relay.py             # Local WebSocket -> FFmpeg -> RTMP/RTMPS multistream relay
├── start_live_server.bat       # One-click Windows launcher for web server + relay
└── docs/
    ├── screenshots/            # Desktop, mobile M3, landscape/vertical overlay & Go Live screenshots
    └── store-assets/           # 512x512 app logo & 1024x500 Play Store feature graphic
```

---

## Privacy & Disclaimer

- **Privacy:** Video recording, audio analysis, and map rendering run locally on your device. Optional Google Maps API keys are stored only in your browser's `localStorage`. Go Live stream keys stay in memory only and are never written to disk or printed to logs.
- **Disclaimer:** Smartphone and laptop microphones provide **indicative** decibel readings only due to hardware variance and uncalibrated gain curves. Official legal enforcement under CPCB / Noise Pollution (Regulation and Control) Rules requires calibrated Class-1 sound level meters operated by authorized personnel.
