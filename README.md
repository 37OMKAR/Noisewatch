# NoiseWatch Evidence Recorder

A zero-build, single-page web application (HTML, CSS, and vanilla JavaScript) designed for communities to monitor ambient noise, record video evidence with permanently **burned-in overlays**, and **multistream live** to platforms like YouTube Live, Instagram Live, X Live, and Facebook Live.

---

## Screenshots

### Landscape (`16:9`) — Burned-In Mini-Map, dB Readout, Violation Alert & 30s Graph
![Landscape 16:9 Overlay](docs/screenshots/landscape-overlay.png)

### Vertical (`9:16`) — Stacked HUD for Reels, Shorts & Instagram Live
![Vertical 9:16 Overlay](docs/screenshots/vertical-overlay.png)

### In-App Go Live (Multistream) Panel
![Go Live Multistream Panel](docs/screenshots/go-live-panel.png)

---

## Key Features

### 1. Statutory Zone Limits & Time Rules (CPCB / Mumbai)
- Built-in statutory limit presets:
  - **Residential:** Day `55 dB` | Night `45 dB` *(default)*
  - **Silence Zone:** Day `50 dB` | Night `40 dB`
  - **Commercial:** Day `65 dB` | Night `55 dB`
  - **Custom Threshold:** Slider from `30 dB` to `110 dB`
- Automatically detects **Daytime (`06:00 – 22:00`)** and **Nighttime (`22:00 – 06:00`)** using local time, with a manual `Auto` / `Day` / `Night` override toggle.
- **Calibration Offset** slider (`-20 dB` to `+20 dB`) with one-click reset to align readings against a reference decibel meter.

### 2. Real-Time Audio Processing (Web Audio API)
- Captures raw microphone audio (echo cancellation, noise suppression, and auto-gain control disabled for cleaner RMS levels).
- Computes live approximate RMS decibel levels via `AudioContext` + `AnalyserNode` (`fftSize = 2048`).
- Maintains a rolling **30-second history buffer** for the live graph and tracks session peak dB, total violation duration, and individual violation events.

### 3. Interactive Map Picker & Burned-In Mini-Map Window (No GPS Required)
- **Live as-you-type autocomplete** powered by **Photon (Komoot)** with typo tolerance and proximity biasing near the map center, plus automatic **Nominatim** fallback and direct `lat, lon` pasting.
- Click anywhere on the interactive **Leaflet** map or **drag the pin** to set the exact location — no GPS permission required. Optional **Use My GPS** button jumps the map to your current device location.
- Renders a **CORS-safe small mini-map window** (OpenStreetMap tiles with Esri World Street Map fallback and offline grid fallback) with a pulsing red pin directly on the **left-hand side of the recorded video**.
- Selectable upper-left overlay modes:
  - `Mini-Map + Address + Coords` *(default)*
  - `Mini-Map + Address`
  - `Address + Coords (No Map)`
  - `Coordinates Only`
  - `Hidden (Date & Time Only)`
- Optional **Location Label Override** to add specific building, society, or gate names.
- Optional **Google Maps Geocoding API Key** setting (stored locally in `localStorage` only) for exact Indian neighbourhood, building, and pincode names (free up to 10,000 requests/month under Google Maps Platform's March 2025 per-SKU cap), with automatic fallback to free OpenStreetMap / Photon.

### 4. Dual-Orientation HTML5 Canvas Compositing (`16:9` & `9:16`)
- Supports both **Landscape (`1280×720` / `1920×1080`)** and **Vertical (`720×1280` / `1080×1920`)** layouts with `Auto` / `16:9` / `9:16` controls and a one-tap toggle button.
- Every frame permanently embeds:
  - **Upper-Left:** Small mini-map window, live date (`DD-MM-YYYY`), time with seconds (`HH:MM:SS`), `DAY`/`NIGHT` badge, selected address/coordinates, and `REC` timer.
  - **Upper-Right (or stacked below in `9:16`):** Large bold dB readout, active zone limit, and flashing red `⚠ VIOLATION DETECTED` badge when exceeding limits.
  - **Violation Summary Banner:** Stamped above the graph whenever a violation occurs (peak dB, total violation duration, event count).
  - **Bottom Graph:** Semi-transparent 30-second scrolling line graph with a horizontal dashed red threshold line (green within limits, red when exceeding).
  - **Live Badge:** Pulsing `LIVE HH:MM:SS` indicator when broadcasting via Go Live.

### 5. Local Video Recording & Evidence Export
- Captures `canvas.captureStream(30)` combined with the live microphone audio track via `MediaRecorder` (`.mp4` when natively supported, otherwise `.webm`).
- **Start Recording** and **Stop & Save** buttons, plus **Auto-Record on Violation (>3s)** with a live countdown toast.
- Post-recording export panel with inline preview, one-click video download, and downloadable **`.txt` incident summary report** containing date, start/end time, frame orientation/resolution, GPS/map coordinates, address, zone limit, calibration offset, peak/average dB, and exact start/end timestamps of every violation event.

### 6. In-App Go Live (Multistream) & Clean Broadcast Feed
- Built-in **Go Live (Multistream)** panel connects over local WebSocket (`ws://127.0.0.1:8766`) to [`stream_relay.py`](stream_relay.py), which encodes once to H.264/AAC FLV via **FFmpeg** and fans out simultaneously using the `tee` muxer (`onfail=ignore` so one dropped platform won't interrupt the others).
- Supported destinations:
  - **YouTube Live** (`16:9` / `9:16`)
  - **Instagram Live** *(recommended: `9:16`)*
  - **X (Twitter) Live** (`16:9` / `9:16`)
  - **Facebook Live** (`16:9` / `9:16`)
  - **Custom RTMP / RTMPS**
- **Clean Feed** button (or `?broadcast=1`) hides all UI chrome and displays only the full-screen canvas for **OBS Studio Browser Source**.
- Stream keys stay **in memory only** and are never saved or logged.

---

## Quick Start

### Option A: One-Click Launcher (Windows)
Double-click [`start_live_server.bat`](start_live_server.bat) to start both:
- Web app: **http://127.0.0.1:8765**
- Go Live relay: **ws://127.0.0.1:8766**

### Option B: Manual Terminal Start
```powershell
# 1. Start the web app server (required for camera/mic permissions)
python -m http.server 8765 --bind 127.0.0.1

# 2. (Optional) Start the Go Live RTMP/RTMPS relay in a second terminal
pip install websockets
python stream_relay.py
```

Open **http://127.0.0.1:8765** in Chrome, Edge, or Firefox.

### Enabling Live Streaming to YouTube / Instagram / X / Facebook
Install **FFmpeg** once and make sure it is available in `PATH`:
```powershell
# Windows (winget)
winget install Gyan.FFmpeg

# macOS (Homebrew)
brew install ffmpeg

# Ubuntu / Debian
sudo apt install ffmpeg
```
Restart `stream_relay.py` — the **Go Live (Multistream)** badge will switch to **`Relay Ready`**. Check one or more platforms, paste your stream key(s), and click **Go Live**.

---

## Android App (Capacitor / Google Play Store)

This repository includes a ready-to-open **Capacitor Android** project (`com.noisewatch.recorder`) with Camera, Microphone, and optional Location permissions preconfigured in `android/app/src/main/AndroidManifest.xml`.

```powershell
# 1. Install dependencies (one time)
npm install

# 2. Whenever you edit index.html / styles.css / app.js, sync to Android
npm run cap:sync

# 3. Open the project in Android Studio
npm run android:open
```

To build a release bundle for the Google Play Store:
1. In **Android Studio**, open **Build → Generate Signed Bundle / APK → Android App Bundle (`.aab`)**.
2. Create and safely back up your release keystore.
3. Upload the `.aab` to [Google Play Console](https://play.google.com/console) along with your hosted [`privacy-policy.html`](privacy-policy.html) URL.

---

## Project Structure

```text
.
├── index.html              # Single-page UI layout and controls
├── styles.css              # High-contrast dark-mode responsive stylesheet
├── app.js                  # Audio RMS meter, map picker, canvas HUD, recorder & relay client
├── privacy-policy.html     # Play Store-ready privacy policy page
├── package.json            # Capacitor dependencies & npm scripts
├── capacitor.config.json   # Capacitor app ID, name, and HTTPS WebView config
├── scripts/copy-web.mjs    # Copies frontend assets into www/ for Capacitor sync
├── android/                # Native Android Studio project (Capacitor)
├── stream_relay.py         # Local WebSocket -> FFmpeg -> RTMP/RTMPS multistream relay
├── start_live_server.bat   # One-click Windows launcher for web server + relay
└── docs/
    └── screenshots/        # README preview screenshots
```

---

## Privacy & Disclaimer

- **Privacy:** Video recording, audio analysis, and map rendering run locally in your browser. Optional Google Maps API keys are stored only in your browser's `localStorage`. Go Live stream keys stay in memory only and are never written to disk or printed to logs.
- **Disclaimer:** Smartphone and laptop microphones provide **indicative** decibel readings only due to hardware variance and uncalibrated gain curves. Official legal enforcement under CPCB / Noise Pollution (Regulation and Control) Rules requires calibrated Class-1 sound level meters operated by authorized personnel.
