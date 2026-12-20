(() => {
  'use strict';

  // ---- Statutory Limits (CPCB / Mumbai Noise Pollution Rules) ----
  const ZONES = {
    residential: { label: 'Residential', day: 55, night: 45 },
    silence: { label: 'Silence Zone', day: 50, night: 40 },
    commercial: { label: 'Commercial', day: 65, night: 55 },
    custom: { label: 'Custom', day: 60, night: 60 },
  };

  const HISTORY_WINDOW_MS = 30_000;
  const SAMPLE_INTERVAL_MS = 100; // 10 Hz -> 300 points over 30s
  const AUTO_RECORD_TRIGGER_MS = 3_000;
  const DB_BASELINE_OFFSET = 94; // Approximate SPL reference baseline for dBFS
  const DB_MIN_GRAPH = 25;
  const DB_MAX_GRAPH = 115;

  // ---- DOM References ----
  const els = {
    canvas: document.getElementById('evidenceCanvas'),
    canvasFrame: document.getElementById('canvasFrame'),
    cameraVideo: document.getElementById('cameraVideo'),
    setupOverlay: document.getElementById('setupOverlay'),
    setupError: document.getElementById('setupError'),
    btnEnableSensors: document.getElementById('btnEnableSensors'),
    btnStartRec: document.getElementById('btnStartRec'),
    btnStopRec: document.getElementById('btnStopRec'),
    btnGoLive: document.getElementById('btnGoLive'),
    goLiveBtnLabel: document.getElementById('goLiveBtnLabel'),
    btnBroadcastMode: document.getElementById('btnBroadcastMode'),
    btnToggleCamFit: document.getElementById('btnToggleCamFit'),
    camFitBtnLabel: document.getElementById('camFitBtnLabel'),
    btnToggleOrientation: document.getElementById('btnToggleOrientation'),
    orientationBtnLabel: document.getElementById('orientationBtnLabel'),
    btnSwitchCam: document.getElementById('btnSwitchCam'),
    toggleAutoRecord: document.getElementById('toggleAutoRecord'),
    autoRecToast: document.getElementById('autoRecToast'),
    autoRecToastText: document.getElementById('autoRecToastText'),

    pillCamera: document.getElementById('pillCamera'),
    pillMic: document.getElementById('pillMic'),
    pillGps: document.getElementById('pillGps'),
    pillTimeMode: document.getElementById('pillTimeMode'),

    metricCurrentDb: document.getElementById('metricCurrentDb'),
    metricLimitDb: document.getElementById('metricLimitDb'),
    metricPeakDb: document.getElementById('metricPeakDb'),
    metricViolationDur: document.getElementById('metricViolationDur'),
    metricRecStatus: document.getElementById('metricRecStatus'),

    zoneSelect: document.getElementById('zoneSelect'),
    customThresholdField: document.getElementById('customThresholdField'),
    customThresholdSlider: document.getElementById('customThresholdSlider'),
    customThresholdValue: document.getElementById('customThresholdValue'),
    activeLimitBadge: document.getElementById('activeLimitBadge'),
    timeRuleHint: document.getElementById('timeRuleHint'),
    segButtons: Array.from(document.querySelectorAll('.seg-btn[data-mode]')),
    orientationHint: document.getElementById('orientationHint'),
    orientationButtons: Array.from(document.querySelectorAll('.seg-btn[data-orientation]')),

    calOffsetSlider: document.getElementById('calOffsetSlider'),
    calOffsetValue: document.getElementById('calOffsetValue'),
    btnResetCal: document.getElementById('btnResetCal'),
    resSelect: document.getElementById('resSelect'),

    btnRefreshGps: document.getElementById('btnRefreshGps'),
    locationSearchInput: document.getElementById('locationSearchInput'),
    btnClearSearch: document.getElementById('btnClearSearch'),
    btnSearchLocation: document.getElementById('btnSearchLocation'),
    locationSearchResults: document.getElementById('locationSearchResults'),
    mapPicker: document.getElementById('mapPicker'),
    gpsDisplaySelect: document.getElementById('gpsDisplaySelect'),
    customLocationInput: document.getElementById('customLocationInput'),
    gpsCoordsText: document.getElementById('gpsCoordsText'),
    gpsAddressText: document.getElementById('gpsAddressText'),
    googleApiKeyInput: document.getElementById('googleApiKeyInput'),
    btnSaveGoogleKey: document.getElementById('btnSaveGoogleKey'),
    btnClearGoogleKey: document.getElementById('btnClearGoogleKey'),
    googleKeyStatus: document.getElementById('googleKeyStatus'),
    geocoderBadge: document.getElementById('geocoderBadge'),

    relayStatusBadge: document.getElementById('relayStatusBadge'),
    relayStatusMsg: document.getElementById('relayStatusMsg'),
    btnCheckRelay: document.getElementById('btnCheckRelay'),
    btnPanelGoLive: document.getElementById('btnPanelGoLive'),
    panelGoLiveLabel: document.getElementById('panelGoLiveLabel'),
    streamBitrateSelect: document.getElementById('streamBitrateSelect'),
    liveStatsBar: document.getElementById('liveStatsBar'),
    liveStatsText: document.getElementById('liveStatsText'),
    urlStreamCustom: document.getElementById('urlStreamCustom'),
    keyStreamCustom: document.getElementById('keyStreamCustom'),

    violationCountBadge: document.getElementById('violationCountBadge'),
    violationLogList: document.getElementById('violationLogList'),
    btnClearLog: document.getElementById('btnClearLog'),

    exportPanel: document.getElementById('exportPanel'),
    exportSummaryMeta: document.getElementById('exportSummaryMeta'),
    exportPreview: document.getElementById('exportPreview'),
    exportStats: document.getElementById('exportStats'),
    btnDownloadVideo: document.getElementById('btnDownloadVideo'),
    downloadVideoLabel: document.getElementById('downloadVideoLabel'),
    btnDownloadReport: document.getElementById('btnDownloadReport'),
    btnDismissExport: document.getElementById('btnDismissExport'),
  };

  const ctx = els.canvas.getContext('2d', { alpha: false });

  // ---- Application State ----
  const state = {
    mediaStream: null,
    audioContext: null,
    analyser: null,
    timeDomainBuf: null,
    videoReady: false,
    micReady: false,
    facingMode: 'environment',
    videoDeviceCount: 0,

    // Settings
    zoneKey: 'residential',
    customLimit: 60,
    timeOverride: 'auto', // 'auto' | 'day' | 'night'
    orientationMode: 'auto', // 'auto' | 'landscape' | 'portrait'
    camFitMode: 'contain', // 'contain' (full-frame, no zoom) | 'cover' (fill)
    camZoom: 1.0,
    hwZoomSupported: false,
    calibrationOffset: 0,
    autoRecordEnabled: false,

    // Location (default Mumbai — can be changed via search, map click, or optional GPS)
    gpsStatus: 'manual', // 'idle' | 'ok' | 'manual' | 'offline' | 'denied'
    gpsDisplayMode: 'map_both', // 'map_both' | 'map_addr' | 'both' | 'coords' | 'hidden'
    customLocation: '',
    coords: { lat: 19.076, lon: 72.8777, accuracy: 0 }, // { lat, lon, accuracy }
    address: 'Mumbai, Maharashtra',
    lastGeocodeKey: '',
    gpsWatchId: null,
    mapZoom: 15,
    mapInstance: null,
    mapMarker: null,
    googleApiKey: (() => {
      try {
        return localStorage.getItem('noisewatch_gmaps_key') || '';
      } catch {
        return '';
      }
    })(),

    // Audio / Telemetry
    currentDb: 0,
    smoothedDb: 0,
    hasAudioReading: false,
    history: [], // [{ t, db, limit, violating }]
    lastSampleTime: 0,
    sessionPeakDb: 0,
    sessionSumDb: 0,
    sessionSampleCount: 0,
    sessionTotalViolationMs: 0,
    lastViolationTickMs: 0,
    violationEvents: [], // [{ start, end, peakDb, limitDb, zoneLabel }]
    activeViolation: null,
    continuousViolationStartMs: null,

    // Recording
    isRecording: false,
    mediaRecorder: null,
    recordedChunks: [],
    recordedMimeType: 'video/webm',
    recordedExt: 'webm',
    recordStartMs: 0,
    recordStartDate: null,
    recordTriggeredByAuto: false,

    // Go Live (Local WebSocket -> FFmpeg -> RTMP/RTMPS Relay)
    relayUrl: 'ws://127.0.0.1:8766',
    relayWs: null,
    relayConnected: false,
    relayFfmpegFound: false,
    isLive: false,
    liveRecorder: null,
    liveStartMs: 0,
    liveBytesSent: 0,
    recordDbSum: 0,
    recordDbCount: 0,
    recordPeakDb: 0,
    recordViolationStartIdx: 0,
    lastExport: null, // { videoUrl, videoBlob, reportText, fileStem, ext }
  };

  // ---- Formatting Helpers ----
  function pad2(n) {
    return String(Math.floor(n)).padStart(2, '0');
  }

  function formatDateDDMMYYYY(date) {
    return `${pad2(date.getDate())}-${pad2(date.getMonth() + 1)}-${date.getFullYear()}`;
  }

  function formatTimeHHMMSS(date) {
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
  }

  function formatDurationMMSS(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) {
      return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)}`;
    }
    return `${pad2(mins)}:${pad2(secs)}`;
  }

  function formatFileStamp(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}_${pad2(date.getHours())}-${pad2(date.getMinutes())}-${pad2(date.getSeconds())}`;
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  // ---- Time Period & Limit Calculation ----
  function getActivePeriod(now = new Date()) {
    if (state.timeOverride === 'day') return 'day';
    if (state.timeOverride === 'night') return 'night';
    const hour = now.getHours();
    return hour >= 6 && hour < 22 ? 'day' : 'night';
  }

  function getActiveLimit(now = new Date()) {
    if (state.zoneKey === 'custom') {
      return state.customLimit;
    }
    const zone = ZONES[state.zoneKey] || ZONES.residential;
    const period = getActivePeriod(now);
    return period === 'day' ? zone.day : zone.night;
  }

  function getActiveZoneLabel(now = new Date()) {
    if (state.zoneKey === 'custom') {
      return `Custom (${state.customLimit} dB)`;
    }
    const zone = ZONES[state.zoneKey] || ZONES.residential;
    const period = getActivePeriod(now);
    return `${zone.label} (${period === 'day' ? 'Day' : 'Night'})`;
  }

  function syncLimitUI() {
    const now = new Date();
    const period = getActivePeriod(now);
    const limit = getActiveLimit(now);

    els.activeLimitBadge.textContent = `${limit} dB`;
    els.metricLimitDb.textContent = `${limit} dB`;
    els.pillTimeMode.textContent = period === 'day' ? 'DAY' : 'NIGHT';
    els.pillTimeMode.classList.toggle('is-night', period === 'night');

    if (state.timeOverride === 'auto') {
      els.timeRuleHint.textContent = `Auto: ${period === 'day' ? 'Day (6 AM–10 PM)' : 'Night (10 PM–6 AM)'}`;
    } else {
      els.timeRuleHint.textContent = `Manual override: ${state.timeOverride === 'day' ? 'Day' : 'Night'}`;
    }
  }

  function setStatusPill(el, status, text) {
    el.classList.remove('is-ok', 'is-warn', 'is-err');
    if (status === 'ok') el.classList.add('is-ok');
    else if (status === 'warn') el.classList.add('is-warn');
    else if (status === 'err') el.classList.add('is-err');
    el.innerHTML = `<span class="dot"></span>${text}`;
  }

  // ---- Orientation & Resolution Management ----
  function getEffectiveOrientation() {
    if (state.orientationMode === 'portrait') return 'portrait';
    if (state.orientationMode === 'landscape') return 'landscape';
    return window.innerHeight > window.innerWidth ? 'portrait' : 'landscape';
  }

  function getTargetDimensions() {
    const tier = els.resSelect.value === '1080' ? 1080 : 720;
    const isPortrait = getEffectiveOrientation() === 'portrait';
    const longSide = tier === 1080 ? 1920 : 1280;
    const shortSide = tier === 1080 ? 1080 : 720;
    return isPortrait
      ? { width: shortSide, height: longSide, isPortrait: true, orientation: 'portrait' }
      : { width: longSide, height: shortSide, isPortrait: false, orientation: 'landscape' };
  }

  function syncOrientationUI() {
    const { width, height, isPortrait } = getTargetDimensions();

    els.canvasFrame.classList.toggle('is-portrait', isPortrait);
    els.orientationBtnLabel.textContent = isPortrait ? 'Vertical 9:16' : 'Landscape 16:9';
    els.orientationHint.textContent =
      state.orientationMode === 'auto'
        ? `Auto (${isPortrait ? 'Vertical' : 'Landscape'})`
        : `Manual (${isPortrait ? '9:16' : '16:9'})`;

    els.orientationButtons.forEach((b) => {
      const active = b.dataset.orientation === state.orientationMode;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-checked', String(active));
    });

    // Update resolution option labels to match orientation
    const opt720 = els.resSelect.querySelector('option[value="720"]');
    const opt1080 = els.resSelect.querySelector('option[value="1080"]');
    if (opt720) {
      opt720.textContent = isPortrait ? 'HD 720p (720 × 1280)' : 'HD 720p (1280 × 720)';
    }
    if (opt1080) {
      opt1080.textContent = isPortrait ? 'Full HD 1080p (1080 × 1920)' : 'Full HD 1080p (1920 × 1080)';
    }

    if (!state.isRecording && (els.canvas.width !== width || els.canvas.height !== height)) {
      els.canvas.width = width;
      els.canvas.height = height;
    }
  }

  function applyCanvasResolution() {
    if (state.isRecording) return;
    syncOrientationUI();
  }

  // ---- Permissions: Camera, Mic, GPS ----
  async function enableSensors() {
    els.setupError.hidden = true;
    els.btnEnableSensors.disabled = true;
    els.btnEnableSensors.textContent = 'Requesting Permissions...';

    try {
      await startMediaStream(state.facingMode);
      els.setupOverlay.hidden = true;
      els.btnStartRec.disabled = false;
      syncGoLiveButtons();

      // Check if multiple cameras exist to enable switch button
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        state.videoDeviceCount = devices.filter((d) => d.kind === 'videoinput').length;
        els.btnSwitchCam.hidden = state.videoDeviceCount < 2;
      } catch {
        els.btnSwitchCam.hidden = true;
      }

      // No forced GPS prompt — users can type/pick any location on the map panel.
      setStatusPill(els.pillGps, 'ok', 'Map');
    } catch (err) {
      console.error('Sensor access failed:', err);
      let msg = 'Unable to access camera or microphone. Please allow permissions and try again.';
      if (err && err.name === 'NotAllowedError') {
        msg = 'Permission denied. Please allow Camera and Microphone access in your browser settings.';
      } else if (err && err.name === 'NotFoundError') {
        msg = 'No camera or microphone found on this device.';
      } else if (!window.isSecureContext) {
        msg = 'Camera/Mic requires HTTPS or localhost. Open this page via a local server or HTTPS.';
      }
      els.setupError.textContent = msg;
      els.setupError.hidden = false;
      els.btnEnableSensors.disabled = false;
      els.btnEnableSensors.textContent = 'Retry Permissions';
    }
  }

  async function startMediaStream(facingMode) {
    // Stop old tracks if switching cameras
    if (state.mediaStream) {
      state.mediaStream.getTracks().forEach((t) => t.stop());
    }

    const constraints = {
      video: {
        facingMode: { ideal: facingMode },
        // Always request natural uncropped camera aspect so Android never digitally crops/zooms in portrait
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    };

    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    state.mediaStream = stream;

    // Reset hardware/digital zoom to widest view (1x / min) if supported
    const videoTrack = stream.getVideoTracks()[0];
    state.hwZoomSupported = false;
    if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
      try {
        const caps = videoTrack.getCapabilities();
        if (caps && caps.zoom && typeof caps.zoom.min === 'number') {
          state.hwZoomSupported = true;
          await videoTrack.applyConstraints({ advanced: [{ zoom: Math.max(caps.zoom.min, Math.min(caps.zoom.max || 3, state.camZoom)) }] });
        }
      } catch {
        state.hwZoomSupported = false;
      }
    }

    // Video element
    els.cameraVideo.srcObject = stream;
    await els.cameraVideo.play();
    state.videoReady = true;
    setStatusPill(els.pillCamera, 'ok', 'Cam');

    // Web Audio API
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length > 0) {
      await setupAudioAnalyser(stream);
      state.micReady = true;
      setStatusPill(els.pillMic, 'ok', 'Mic');
    } else {
      state.micReady = false;
      setStatusPill(els.pillMic, 'err', 'No Mic');
    }
  }

  async function setupAudioAnalyser(stream) {
    if (!state.audioContext) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      state.audioContext = new AudioCtx();
    }
    if (state.audioContext.state === 'suspended') {
      await state.audioContext.resume();
    }

    // Disconnect previous source node if present
    if (state.sourceNode) {
      try {
        state.sourceNode.disconnect();
      } catch {
        // ignore
      }
    }

    const source = state.audioContext.createMediaStreamSource(stream);
    const analyser = state.audioContext.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.25;
    source.connect(analyser);

    state.sourceNode = source;
    state.analyser = analyser;
    state.timeDomainBuf = new Float32Array(analyser.fftSize);
  }

  async function switchCamera() {
    if (state.isRecording) return;
    state.facingMode = state.facingMode === 'environment' ? 'user' : 'environment';
    try {
      await startMediaStream(state.facingMode);
    } catch (err) {
      console.warn('Could not switch camera:', err);
    }
  }

  // ---- GPS & Reverse Geocoding ----
  function requestGpsLocation() {
    if (!('geolocation' in navigator)) {
      state.gpsStatus = 'offline';
      setStatusPill(els.pillGps, 'warn', 'No GPS');
      els.gpsCoordsText.textContent = 'Geolocation unsupported';
      els.gpsAddressText.textContent = 'Unavailable';
      return;
    }

    setStatusPill(els.pillGps, 'warn', 'GPS...');
    els.gpsCoordsText.textContent = 'Acquiring fix...';

    const onSuccess = (pos) => {
      const { latitude, longitude, accuracy } = pos.coords;
      const key = `${latitude.toFixed(3)},${longitude.toFixed(3)}`;
      const needGeocode = key !== state.lastGeocodeKey;
      if (needGeocode) state.lastGeocodeKey = key;
      setSelectedLocation(latitude, longitude, {
        accuracy,
        status: 'ok',
        zoom: 16,
        skipGeocode: !needGeocode,
      });
    };

    const onError = (err) => {
      console.warn('GPS error:', err);
      if (err.code === 1) {
        state.gpsStatus = 'denied';
        setStatusPill(els.pillGps, 'err', 'GPS Off');
        els.gpsCoordsText.textContent = 'Location permission denied';
        els.gpsAddressText.textContent = 'Enable location to embed address';
      } else {
        state.gpsStatus = 'offline';
        setStatusPill(els.pillGps, 'warn', 'GPS Wait');
        if (!state.coords) {
          els.gpsCoordsText.textContent = 'Signal unavailable / Offline';
          els.gpsAddressText.textContent = 'Coordinates will appear once fixed';
        }
      }
    };

    navigator.geolocation.getCurrentPosition(onSuccess, onError, {
      enableHighAccuracy: true,
      timeout: 12000,
      maximumAge: 15000,
    });
  }

  function formatPhotonReverse(properties) {
    if (!properties) return '';
    const p = properties;
    const primary = p.name || p.street || p.locality;
    const area = p.district && p.district !== primary ? p.district : p.locality;
    const parts = [primary, area, p.city || p.state].filter(Boolean);
    const unique = [];
    for (const part of parts) {
      if (!unique.includes(part)) unique.push(part);
    }
    return unique.slice(0, 3).join(', ');
  }

  const GOOGLE_KEY_STORAGE = 'noisewatch_gmaps_key';

  function syncGoogleKeyUI(statusMsg = '') {
    const hasKey = Boolean(state.googleApiKey);
    els.geocoderBadge.textContent = hasKey ? 'Google' : 'Free OSM';
    els.geocoderBadge.classList.toggle('badge-google', hasKey);
    els.btnClearGoogleKey.hidden = !hasKey;
    els.googleApiKeyInput.value = hasKey ? state.googleApiKey : '';
    if (statusMsg) {
      els.googleKeyStatus.textContent = statusMsg;
    } else {
      els.googleKeyStatus.textContent = hasKey
        ? 'Active — using Google Geocoding API (fallback: OpenStreetMap).'
        : 'No key set — using free OpenStreetMap / Photon.';
    }
  }

  function cleanGoogleAddress(formatted) {
    if (!formatted) return '';
    return formatted.replace(/,\s*India$/i, '').trim();
  }

  async function reverseGeocodeGoogle(lat, lon, signal) {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(lat)},${encodeURIComponent(lon)}&key=${encodeURIComponent(state.googleApiKey)}`;
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`Google HTTP ${res.status}`);
    const data = await res.json();
    if (data.status !== 'OK' || !Array.isArray(data.results) || data.results.length === 0) {
      throw new Error(data.error_message || `Google status: ${data.status}`);
    }
    // Prefer a specific street/sublocality/premise result over a bare plus code
    const best =
      data.results.find((r) => !r.types.includes('plus_code') && (r.types.includes('street_address') || r.types.includes('premise') || r.types.includes('route') || r.types.includes('sublocality') || r.types.includes('neighborhood'))) ||
      data.results.find((r) => !r.types.includes('plus_code')) ||
      data.results[0];
    return cleanGoogleAddress(best.formatted_address);
  }

  async function searchGoogleGeocoding(query, signal) {
    const bounds = state.coords
      ? `&bounds=${(state.coords.lat - 0.25).toFixed(4)},${(state.coords.lon - 0.25).toFixed(4)}|${(state.coords.lat + 0.25).toFixed(4)},${(state.coords.lon + 0.25).toFixed(4)}`
      : '';
    const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}${bounds}&region=in&key=${encodeURIComponent(state.googleApiKey)}`;
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`Google HTTP ${res.status}`);
    const data = await res.json();
    if (data.status === 'ZERO_RESULTS') return [];
    if (data.status !== 'OK' || !Array.isArray(data.results)) {
      throw new Error(data.error_message || `Google status: ${data.status}`);
    }
    return data.results.slice(0, 6).map((r) => {
      const cleaned = cleanGoogleAddress(r.formatted_address);
      const parts = cleaned.split(',').map((s) => s.trim()).filter(Boolean);
      const title = parts[0] || cleaned;
      const sub = parts.slice(1).join(', ');
      const primaryType = (r.types && r.types[0]) || 'place';
      const badge = primaryType.replace(/_/g, ' ').slice(0, 6).toUpperCase();
      return {
        title,
        sub,
        compact: cleaned,
        lat: r.geometry.location.lat,
        lon: r.geometry.location.lng,
        badge,
      };
    });
  }

  async function reverseGeocode(lat, lon) {
    const fallback = `Lat ${lat.toFixed(5)}, Lon ${lon.toFixed(5)}`;
    els.gpsAddressText.textContent = 'Resolving address...';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);

    try {
      // Optional Primary: Google Geocoding API (exact neighbourhood/pincode names)
      if (state.googleApiKey) {
        try {
          const gAddr = await reverseGeocodeGoogle(lat, lon, controller.signal);
          if (gAddr) {
            state.address = gAddr;
            els.gpsAddressText.textContent = gAddr;
            return;
          }
        } catch (gErr) {
          console.warn('Google reverse geocode fallback:', gErr);
          els.googleKeyStatus.textContent = `Google error (${gErr.message}) — fell back to OSM.`;
        }
      }

      // Free Primary: Photon reverse geocoding (street-level accuracy)
      const photonUrl = `https://photon.komoot.io/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&limit=3&lang=en`;
      const pRes = await fetch(photonUrl, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (pRes.ok) {
        const pData = await pRes.json();
        const features = Array.isArray(pData && pData.features) ? pData.features : [];
        const best =
          features.find((f) => f.properties && (f.properties.type === 'street' || f.properties.type === 'house')) ||
          features[0];
        if (best && best.properties) {
          const addr = formatPhotonReverse(best.properties);
          if (addr) {
            state.address = addr;
            els.gpsAddressText.textContent = addr;
            return;
          }
        }
      }

      // Fallback: Nominatim reverse geocoding
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=18&addressdetails=1`;
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const shortAddr = formatCompactAddress(data) || data.display_name || fallback;
      state.address = shortAddr;
      els.gpsAddressText.textContent = shortAddr;
    } catch {
      state.address = '';
      els.gpsAddressText.textContent = `Offline — ${fallback}`;
    } finally {
      clearTimeout(timer);
    }
  }

  function formatCompactAddress(data) {
    if (!data || !data.address) return '';
    const a = data.address;
    const parts = [
      a.road || a.pedestrian || a.neighbourhood || a.suburb,
      a.suburb && a.suburb !== a.road ? a.suburb : a.city_district,
      a.city || a.town || a.village || a.state_district,
      a.state,
    ].filter(Boolean);
    // Deduplicate consecutive identical names
    const unique = [];
    for (const p of parts) {
      if (!unique.includes(p)) unique.push(p);
    }
    return unique.slice(0, 3).join(', ');
  }

  // ---- Real-Time RMS Decibel Computation ----
  function sampleAudioDb(nowMs) {
    if (!state.analyser || !state.timeDomainBuf) return;

    state.analyser.getFloatTimeDomainData(state.timeDomainBuf);
    let sumSq = 0;
    const len = state.timeDomainBuf.length;
    for (let i = 0; i < len; i++) {
      const s = state.timeDomainBuf[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / len);
    const dbfs = 20 * Math.log10(Math.max(rms, 1e-6));
    const rawSpl = dbfs + DB_BASELINE_OFFSET + state.calibrationOffset;
    const clamped = Math.max(20, Math.min(130, rawSpl));

    if (!state.hasAudioReading) {
      state.smoothedDb = clamped;
      state.hasAudioReading = true;
    } else {
      // Slightly faster rise than decay for responsive violation detection
      const alpha = clamped > state.smoothedDb ? 0.35 : 0.18;
      state.smoothedDb = state.smoothedDb + alpha * (clamped - state.smoothedDb);
    }
    state.currentDb = state.smoothedDb;

    // Sample into rolling 30s history at ~10 Hz
    if (nowMs - state.lastSampleTime >= SAMPLE_INTERVAL_MS) {
      const nowDate = new Date();
      const limit = getActiveLimit(nowDate);
      const violating = state.currentDb > limit;
      const dtMs = state.lastSampleTime > 0 ? Math.min(nowMs - state.lastSampleTime, 500) : 0;

      state.lastSampleTime = nowMs;
      state.history.push({ t: nowMs, db: state.currentDb, limit, violating });

      // Trim history older than 30 seconds
      const cutoff = nowMs - HISTORY_WINDOW_MS;
      while (state.history.length > 0 && state.history[0].t < cutoff) {
        state.history.shift();
      }

      // Session statistics
      if (state.currentDb > state.sessionPeakDb) {
        state.sessionPeakDb = state.currentDb;
      }
      state.sessionSumDb += state.currentDb;
      state.sessionSampleCount += 1;

      if (state.isRecording) {
        state.recordDbSum += state.currentDb;
        state.recordDbCount += 1;
        if (state.currentDb > state.recordPeakDb) {
          state.recordPeakDb = state.currentDb;
        }
      }

      // Violation event tracking
      if (violating) {
        state.sessionTotalViolationMs += dtMs;
        if (!state.activeViolation) {
          state.activeViolation = {
            start: nowDate,
            end: nowDate,
            startMs: nowMs,
            peakDb: state.currentDb,
            limitDb: limit,
            zoneLabel: getActiveZoneLabel(nowDate),
          };
          state.violationEvents.unshift(state.activeViolation);
          renderViolationLog();
        } else {
          state.activeViolation.end = nowDate;
          if (state.currentDb > state.activeViolation.peakDb) {
            state.activeViolation.peakDb = state.currentDb;
          }
          // Refresh top active item periodically
          updateActiveViolationLogRow();
        }

        // Auto-record check (>3s sustained violation)
        if (state.continuousViolationStartMs === null) {
          state.continuousViolationStartMs = nowMs;
        }
        const elapsed = nowMs - state.continuousViolationStartMs;
        if (state.autoRecordEnabled && !state.isRecording && state.videoReady) {
          const remaining = Math.max(0, (AUTO_RECORD_TRIGGER_MS - elapsed) / 1000);
          if (elapsed >= AUTO_RECORD_TRIGGER_MS) {
            els.autoRecToast.hidden = true;
            startRecording(true);
          } else {
            els.autoRecToastText.textContent = `Violation sustained — Auto-recording in ${remaining.toFixed(1)}s`;
            els.autoRecToast.hidden = false;
          }
        } else {
          els.autoRecToast.hidden = true;
        }
      } else {
        state.continuousViolationStartMs = null;
        els.autoRecToast.hidden = true;
        if (state.activeViolation) {
          state.activeViolation.end = nowDate;
          state.activeViolation = null;
          renderViolationLog();
        }
      }

      updateTelemetryUI(limit, violating);
    }
  }

  function updateTelemetryUI(limit, violating) {
    els.metricCurrentDb.textContent = `${state.currentDb.toFixed(1)} dB`;
    els.metricCurrentDb.classList.toggle('is-danger', violating);
    els.metricCurrentDb.classList.toggle('is-ok', !violating);

    els.metricLimitDb.textContent = `${limit} dB`;
    els.metricPeakDb.textContent = `${state.sessionPeakDb.toFixed(1)} dB`;
    els.metricPeakDb.classList.toggle('is-danger', state.sessionPeakDb > limit);
    els.metricViolationDur.textContent = formatDurationMMSS(state.sessionTotalViolationMs);

    els.canvasFrame.classList.toggle('is-violating', violating);
    els.canvasFrame.classList.toggle('is-recording', state.isRecording);

    if (state.isRecording) {
      const recElapsed = performance.now() - state.recordStartMs;
      els.metricRecStatus.textContent = `REC ${formatDurationMMSS(recElapsed)}`;
      els.metricRecStatus.classList.add('is-rec');
    } else {
      els.metricRecStatus.textContent = violating ? 'VIOLATION' : 'MONITORING';
      els.metricRecStatus.classList.remove('is-rec');
    }
  }

  // ---- Violation Log DOM Rendering ----
  function renderViolationLog() {
    els.violationCountBadge.textContent = `${state.violationEvents.length} ${state.violationEvents.length === 1 ? 'event' : 'events'}`;

    if (state.violationEvents.length === 0) {
      els.violationLogList.innerHTML = '<p class="empty-log">No noise violations recorded in this session.</p>';
      return;
    }

    const fragment = document.createDocumentFragment();
    state.violationEvents.slice(0, 50).forEach((ev, idx) => {
      const item = document.createElement('div');
      const isActive = ev === state.activeViolation;
      item.className = `log-item${isActive ? ' is-active' : ''}`;
      if (idx === 0 && isActive) item.id = 'activeLogItem';

      const durSec = Math.max(0.1, (ev.end.getTime() - ev.start.getTime()) / 1000).toFixed(1);
      item.innerHTML = `
        <div>
          <div class="log-time">${formatTimeHHMMSS(ev.start)}${isActive ? ' · ACTIVE' : ` – ${formatTimeHHMMSS(ev.end)}`}</div>
          <div class="log-meta">${ev.zoneLabel} · Limit ${ev.limitDb} dB · ${durSec}s</div>
        </div>
        <div class="log-peak">${ev.peakDb.toFixed(1)} dB</div>
      `;
      fragment.appendChild(item);
    });

    els.violationLogList.innerHTML = '';
    els.violationLogList.appendChild(fragment);
  }

  function updateActiveViolationLogRow() {
    const activeEl = document.getElementById('activeLogItem');
    const ev = state.activeViolation;
    if (!activeEl || !ev) return;
    const durSec = Math.max(0.1, (ev.end.getTime() - ev.start.getTime()) / 1000).toFixed(1);
    const meta = activeEl.querySelector('.log-meta');
    const peak = activeEl.querySelector('.log-peak');
    if (meta) meta.textContent = `${ev.zoneLabel} · Limit ${ev.limitDb} dB · ${durSec}s`;
    if (peak) peak.textContent = `${ev.peakDb.toFixed(1)} dB`;
  }

  // ---- Canvas Drawing Helpers ----
  function drawRoundedRect(c, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + radius, y);
    c.arcTo(x + w, y, x + w, y + h, radius);
    c.arcTo(x + w, y + h, x, y + h, radius);
    c.arcTo(x, y + h, x, y, radius);
    c.arcTo(x, y, x + w, y, radius);
    c.closePath();
  }

  function drawVideoCover(video, cw, ch) {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return false;

    const videoRatio = vw / vh;
    const canvasRatio = cw / ch;
    let sx = 0, sy = 0, sw = vw, sh = vh;

    if (videoRatio > canvasRatio) {
      sw = vh * canvasRatio;
      sx = (vw - sw) / 2;
    } else {
      sh = vw / canvasRatio;
      sy = (vh - sh) / 2;
    }

    // Apply digital zoom crop if hardware zoom is not active
    const z = !state.hwZoomSupported ? Math.max(1, state.camZoom || 1) : 1;
    if (z > 1.01) {
      const zw = sw / z;
      const zh = sh / z;
      sx += (sw - zw) / 2;
      sy += (sh - zh) / 2;
      sw = zw;
      sh = zh;
    }

    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, cw, ch);
    return true;
  }

  function drawVideoContain(video, cw, ch) {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return false;

    ctx.fillStyle = '#05070b';
    ctx.fillRect(0, 0, cw, ch);

    const videoRatio = vw / vh;
    const canvasRatio = cw / ch;
    let dw = cw, dh = ch, dx = 0, dy = 0;

    if (videoRatio > canvasRatio) {
      dw = cw;
      dh = cw / videoRatio;
      dy = (ch - dh) / 2;
    } else {
      dh = ch;
      dw = ch * videoRatio;
      dx = (cw - dw) / 2;
    }

    let sx = 0, sy = 0, sw = vw, sh = vh;
    const z = !state.hwZoomSupported ? Math.max(1, state.camZoom || 1) : 1;
    if (z > 1.01) {
      sw = vw / z;
      sh = vh / z;
      sx = (vw - sw) / 2;
      sy = (vh - sh) / 2;
    }

    ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh);
    return true;
  }

  function drawStandbyBackground(cw, ch, scale) {
    const grad = ctx.createLinearGradient(0, 0, cw, ch);
    grad.addColorStop(0, '#09101a');
    grad.addColorStop(1, '#0d1522');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cw, ch);

    // Subtle field grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
    ctx.lineWidth = Math.max(1, scale);
    const step = 64 * scale;
    for (let x = 0; x < cw; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, ch);
      ctx.stroke();
    }
    for (let y = 0; y < ch; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(cw, y);
      ctx.stroke();
    }
  }

  function truncateText(text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let t = text;
    while (t.length > 4 && ctx.measureText(`${t}…`).width > maxWidth) {
      t = t.slice(0, -1);
    }
    return `${t}…`;
  }

  // ---- Interactive Map Picker & Location Search (No GPS Required) ----
  const tileCache = new Map();

  function latLonToTileFloat(lat, lon, zoom) {
    const n = Math.pow(2, zoom);
    const latRad = (lat * Math.PI) / 180;
    const x = ((lon + 180) / 360) * n;
    const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
    return { x, y };
  }

  function getMiniMapTile(z, x, y) {
    const n = Math.pow(2, z);
    if (y < 0 || y >= n) return null;
    const wx = ((x % n) + n) % n;
    const key = `${z}/${wx}/${y}`;
    if (tileCache.has(key)) {
      return tileCache.get(key);
    }

    const entry = { img: null, loaded: false, failed: false };
    tileCache.set(key, entry);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      entry.img = img;
      entry.loaded = true;
    };
    img.onerror = () => {
      // Fallback to Esri World Street Map (also keyless & CORS-enabled)
      const fb = new Image();
      fb.crossOrigin = 'anonymous';
      fb.onload = () => {
        entry.img = fb;
        entry.loaded = true;
      };
      fb.onerror = () => {
        entry.failed = true;
      };
      fb.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${wx}`;
    };
    // OpenStreetMap standard tiles (keyless, Access-Control-Allow-Origin: *)
    img.src = `https://tile.openstreetmap.org/${z}/${wx}/${y}.png`;
    return entry;
  }

  function drawMiniMapOnCanvas(mx, my, mw, mh, scale, nowMs) {
    ctx.save();
    drawRoundedRect(ctx, mx, my, mw, mh, 9 * scale);
    ctx.clip();

    // Base fallback dark map background
    ctx.fillStyle = '#0e1726';
    ctx.fillRect(mx, my, mw, mh);

    const lat = state.coords ? state.coords.lat : 19.076;
    const lon = state.coords ? state.coords.lon : 72.8777;
    const zoom = Math.max(11, Math.min(17, Math.round(state.mapZoom || 15)));
    const tileSize = 256;

    const center = latLonToTileFloat(lat, lon, zoom);
    const centerTileX = Math.floor(center.x);
    const centerTileY = Math.floor(center.y);
    const fracX = (center.x - centerTileX) * tileSize;
    const fracY = (center.y - centerTileY) * tileSize;

    // Render scale slightly zoomed out so streets fit nicely inside the small window
    const mapDrawScale = Math.max(0.55, Math.min(1.0, (mw / 160) * 0.72));
    const drawSize = tileSize * mapDrawScale;
    const originX = mx + mw / 2 - fracX * mapDrawScale;
    const originY = my + mh / 2 - fracY * mapDrawScale;

    let drewAnyTile = false;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = centerTileX + dx;
        const ty = centerTileY + dy;
        const tile = getMiniMapTile(zoom, tx, ty);
        if (tile && tile.loaded && tile.img) {
          ctx.drawImage(
            tile.img,
            originX + dx * drawSize,
            originY + dy * drawSize,
            drawSize + 0.5,
            drawSize + 0.5
          );
          drewAnyTile = true;
        }
      }
    }

    if (!drewAnyTile) {
      // Crisp offline grid fallback
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.lineWidth = Math.max(1, scale);
      const step = 18 * scale;
      for (let gx = mx; gx < mx + mw; gx += step) {
        ctx.beginPath();
        ctx.moveTo(gx, my);
        ctx.lineTo(gx, my + mh);
        ctx.stroke();
      }
      for (let gy = my; gy < my + mh; gy += step) {
        ctx.beginPath();
        ctx.moveTo(mx, gy);
        ctx.lineTo(mx + mw, gy);
        ctx.stroke();
      }
    }

    // Center pulsing red location pin
    const px = mx + mw / 2;
    const py = my + mh / 2;
    const pulse = (nowMs % 1600) / 1600;
    ctx.beginPath();
    ctx.arc(px, py, (6 + pulse * 14) * scale, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(239, 68, 68, ${(1 - pulse) * 0.45})`;
    ctx.fill();

    // Pin teardrop / dot
    ctx.beginPath();
    ctx.arc(px, py, 5.5 * scale, 0, Math.PI * 2);
    ctx.fillStyle = '#ef4444';
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, 2 * scale);
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    // Subtle bottom shade label
    const lblH = 16 * scale;
    ctx.fillStyle = 'rgba(7, 11, 18, 0.72)';
    ctx.fillRect(mx, my + mh - lblH, mw, lblH);
    ctx.font = `700 ${Math.round(9.5 * scale)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.fillText(`MAP · Z${zoom}`, px, my + mh - 4.5 * scale);

    ctx.restore();

    // Crisp border around the small map window
    drawRoundedRect(ctx, mx, my, mw, mh, 9 * scale);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.stroke();
  }

  function setSelectedLocation(lat, lon, opts = {}) {
    const accuracy = typeof opts.accuracy === 'number' ? opts.accuracy : 0;
    state.coords = { lat, lon, accuracy };
    if (opts.status) state.gpsStatus = opts.status;
    setStatusPill(els.pillGps, 'ok', opts.status === 'ok' ? 'GPS' : 'Map');

    els.gpsCoordsText.textContent = accuracy > 0
      ? `${lat.toFixed(6)}, ${lon.toFixed(6)} (±${Math.round(accuracy)}m)`
      : `${lat.toFixed(6)}, ${lon.toFixed(6)}`;

    if (opts.address) {
      state.address = opts.address;
      els.gpsAddressText.textContent = opts.address;
    } else if (!opts.skipGeocode) {
      reverseGeocode(lat, lon);
    }

    if (state.mapInstance && state.mapMarker) {
      state.mapMarker.setLatLng([lat, lon]);
      if (opts.panMap !== false) {
        state.mapInstance.setView([lat, lon], opts.zoom || state.mapInstance.getZoom(), { animate: true });
      }
    }
  }

  function initMapPicker() {
    if (!window.L || !els.mapPicker) {
      if (els.mapPicker) {
        els.mapPicker.innerHTML = '<div class="search-empty">Map library unavailable offline. Use search or coordinates.</div>';
      }
      return;
    }

    const startLat = state.coords.lat;
    const startLon = state.coords.lon;

    const map = L.map(els.mapPicker, {
      zoomControl: true,
      attributionControl: false,
    }).setView([startLat, startLon], state.mapZoom);

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      crossOrigin: true,
    }).addTo(map);

    const marker = L.marker([startLat, startLon], { draggable: true }).addTo(map);

    map.on('click', (e) => {
      const { lat, lng } = e.latlng;
      setSelectedLocation(lat, lng, { status: 'manual', panMap: false });
    });

    map.on('zoomend', () => {
      state.mapZoom = map.getZoom();
    });

    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      setSelectedLocation(pos.lat, pos.lng, { status: 'manual', panMap: false });
    });

    state.mapInstance = map;
    state.mapMarker = marker;

    // Warm up the initial mini-map tiles right away
    const c = latLonToTileFloat(startLat, startLon, state.mapZoom);
    getMiniMapTile(state.mapZoom, Math.floor(c.x), Math.floor(c.y));
    setTimeout(() => map.invalidateSize(), 200);
  }

  let searchDebounceTimer = null;
  let searchAbortController = null;
  let currentSearchItems = [];
  let activeSearchIdx = -1;

  function closeSearchResults() {
    els.locationSearchResults.hidden = true;
    els.locationSearchInput.setAttribute('aria-expanded', 'false');
    activeSearchIdx = -1;
  }

  function tryParseCoords(text) {
    const m = text.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/);
    if (!m) return null;
    const lat = parseFloat(m[1]);
    const lon = parseFloat(m[2]);
    if (Number.isNaN(lat) || Number.isNaN(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return null;
    }
    return { lat, lon };
  }

  function normalizePhotonFeature(feature) {
    const p = feature.properties || {};
    const coords = (feature.geometry && feature.geometry.coordinates) || [];
    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    if (Number.isNaN(lat) || Number.isNaN(lon)) return null;

    const title = p.name || p.street || p.locality || p.district || p.city || 'Unnamed Place';
    const subParts = [p.street, p.locality, p.district, p.city, p.state, p.postcode]
      .filter(Boolean)
      .filter((v, i, arr) => v !== title && arr.indexOf(v) === i);
    const sub = subParts.slice(0, 4).join(', ');

    const compactParts = [title, p.locality || p.district, p.city || p.state]
      .filter(Boolean)
      .filter((v, i, arr) => arr.indexOf(v) === i);
    const compact = compactParts.slice(0, 3).join(', ');

    const typeMap = {
      house: 'PLACE',
      street: 'ROAD',
      locality: 'AREA',
      district: 'AREA',
      city: 'CITY',
      county: 'DIST',
      state: 'STATE',
      country: 'CNTRY',
    };
    const badge = typeMap[p.type] || (p.osm_value ? p.osm_value.replace(/_/g, ' ').slice(0, 6).toUpperCase() : 'MAP');

    return { title, sub: sub || p.country || '', compact: compact || title, lat, lon, badge };
  }

  function normalizeNominatimItem(item) {
    const lat = parseFloat(item.lat);
    const lon = parseFloat(item.lon);
    if (Number.isNaN(lat) || Number.isNaN(lon)) return null;
    const parts = (item.display_name || '').split(',').map((s) => s.trim()).filter(Boolean);
    const title = item.name || parts[0] || 'Unnamed Place';
    const sub = parts.filter((p) => p !== title).slice(0, 4).join(', ');
    const compact = formatCompactAddress(item) || parts.slice(0, 3).join(', ') || title;
    const badge = (item.type || item.class || 'MAP').replace(/_/g, ' ').slice(0, 6).toUpperCase();
    return { title, sub, compact, lat, lon, badge };
  }

  async function searchPhoton(query, signal) {
    const lat = state.coords ? state.coords.lat : 19.076;
    const lon = state.coords ? state.coords.lon : 72.8777;
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}&limit=7&lang=en`;
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Photon HTTP ${res.status}`);
    const data = await res.json();
    const features = Array.isArray(data && data.features) ? data.features : [];
    return features.map(normalizePhotonFeature).filter(Boolean);
  }

  async function searchNominatim(query, signal) {
    const viewBias = state.coords
      ? `&viewbox=${(state.coords.lon - 0.35).toFixed(4)},${(state.coords.lat + 0.35).toFixed(4)},${(state.coords.lon + 0.35).toFixed(4)},${(state.coords.lat - 0.35).toFixed(4)}`
      : '';
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&addressdetails=1&q=${encodeURIComponent(query)}${viewBias}`;
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data.map(normalizeNominatimItem).filter(Boolean) : [];
  }

  function applySearchSelection(item) {
    state.mapZoom = 16;
    setSelectedLocation(item.lat, item.lon, {
      status: 'manual',
      address: item.compact,
      zoom: 16,
      skipGeocode: Boolean(item.skipGeocode === false ? false : true),
    });
    els.locationSearchInput.value = item.title;
    els.btnClearSearch.hidden = false;
    closeSearchResults();
  }

  function updateActiveSearchHighlight() {
    const buttons = Array.from(els.locationSearchResults.querySelectorAll('.search-result-btn'));
    buttons.forEach((btn, idx) => {
      const active = idx === activeSearchIdx;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
      if (active) btn.scrollIntoView({ block: 'nearest' });
    });
  }

  function renderSearchResults(items) {
    currentSearchItems = items;
    activeSearchIdx = items.length > 0 ? 0 : -1;
    els.locationSearchResults.hidden = false;
    els.locationSearchInput.setAttribute('aria-expanded', 'true');

    if (items.length === 0) {
      els.locationSearchResults.innerHTML = '<div class="search-empty">No matching places found. Try a street, landmark, or paste lat, lon.</div>';
      return;
    }

    els.locationSearchResults.innerHTML = '';
    items.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'option';
      btn.className = `search-result-btn${idx === activeSearchIdx ? ' is-active' : ''}`;
      btn.setAttribute('aria-selected', String(idx === activeSearchIdx));
      btn.innerHTML = `
        <span class="result-main">
          <span class="result-title"></span>
          <span class="result-sub"></span>
        </span>
        <span class="result-type"></span>
      `;
      btn.querySelector('.result-title').textContent = item.title;
      btn.querySelector('.result-sub').textContent = item.sub || `${item.lat.toFixed(5)}, ${item.lon.toFixed(5)}`;
      btn.querySelector('.result-type').textContent = item.badge;
      btn.addEventListener('click', () => applySearchSelection(item));
      els.locationSearchResults.appendChild(btn);
    });
  }

  function scheduleLocationSearch(rawQuery) {
    clearTimeout(searchDebounceTimer);
    const query = (rawQuery || '').trim();
    els.btnClearSearch.hidden = query.length === 0;

    if (query.length < 2) {
      if (searchAbortController) searchAbortController.abort();
      currentSearchItems = [];
      closeSearchResults();
      return;
    }

    const delayMs = state.googleApiKey ? 450 : 220;
    searchDebounceTimer = setTimeout(() => {
      searchLocation(query, { silentSpinner: true });
    }, delayMs);
  }

  async function searchLocation(rawQuery, opts = {}) {
    const query = (rawQuery || '').trim();
    if (!query) return;

    // Direct Lat, Lon paste support (e.g. "19.2488, 72.8529")
    const parsedCoords = tryParseCoords(query);
    if (parsedCoords) {
      const item = {
        title: `${parsedCoords.lat.toFixed(5)}, ${parsedCoords.lon.toFixed(5)}`,
        sub: 'Exact coordinates',
        compact: `${parsedCoords.lat.toFixed(5)}, ${parsedCoords.lon.toFixed(5)}`,
        lat: parsedCoords.lat,
        lon: parsedCoords.lon,
        badge: 'GPS',
        skipGeocode: false,
      };
      if (opts.autoSelectIfCoords) {
        applySearchSelection(item);
        return;
      }
      renderSearchResults([item]);
      return;
    }

    if (searchAbortController) {
      searchAbortController.abort();
    }
    searchAbortController = new AbortController();
    const { signal } = searchAbortController;

    if (!opts.silentSpinner) {
      els.btnSearchLocation.disabled = true;
      els.btnSearchLocation.textContent = '...';
    }
    els.locationSearchResults.hidden = false;
    els.locationSearchInput.setAttribute('aria-expanded', 'true');
    if (currentSearchItems.length === 0) {
      els.locationSearchResults.innerHTML = '<div class="search-empty">Searching places...</div>';
    }

    try {
      let items = [];

      // Optional Primary: Google Geocoding API when user saved a key
      if (state.googleApiKey) {
        try {
          items = await searchGoogleGeocoding(query, signal);
        } catch (gErr) {
          if (gErr && gErr.name === 'AbortError') return;
          console.warn('Google search fallback:', gErr);
          els.googleKeyStatus.textContent = `Google error (${gErr.message}) — fell back to OSM.`;
        }
      }

      // Free Primary: Photon (fast, typo-tolerant, location-biased autocomplete)
      if (items.length === 0) {
        items = await searchPhoton(query, signal);
      }

      // Fallback: Nominatim if Photon returned no results
      if (items.length === 0) {
        items = await searchNominatim(query, signal);
      }

      if (signal.aborted) return;
      renderSearchResults(items);
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      try {
        const fallbackItems = await searchNominatim(query, signal);
        if (!signal.aborted) renderSearchResults(fallbackItems);
      } catch (fbErr) {
        if (fbErr && fbErr.name === 'AbortError') return;
        els.locationSearchResults.innerHTML = '<div class="search-empty">Search unavailable (offline?). Click directly on the map.</div>';
      }
    } finally {
      if (!opts.silentSpinner) {
        els.btnSearchLocation.disabled = false;
        els.btnSearchLocation.textContent = 'Find';
      }
    }
  }

  function getOverlayLocationLines() {
    const mode = state.gpsDisplayMode;
    if (mode === 'hidden') {
      return [];
    }

    const liveCoords = state.coords
      ? `${state.coords.lat.toFixed(6)}, ${state.coords.lon.toFixed(6)}`
      : 'Coordinates pending';

    const labelAddr = state.customLocation.trim()
      || state.address
      || (state.coords ? 'Selected Map Point' : 'Location pending');

    if (mode === 'coords') {
      return [{ text: `GPS: ${liveCoords}`, kind: 'coords' }];
    }
    if (mode === 'map_addr') {
      return [{ text: labelAddr, kind: 'addr' }];
    }
    // 'map_both' or 'both'
    return [
      { text: labelAddr, kind: 'addr' },
      { text: `GPS: ${liveCoords}`, kind: 'coords' },
    ];
  }

  // ---- Main Render Loop (Canvas Compositing) ----
  function renderFrame(nowMs) {
    sampleAudioDb(nowMs);

    const cw = els.canvas.width;
    const ch = els.canvas.height;
    const isPortrait = ch > cw;
    const scale = isPortrait ? cw / 720 : cw / 1280;
    const pad = Math.round((isPortrait ? 18 : 22) * scale);

    const nowDate = new Date();
    const period = getActivePeriod(nowDate);
    const limit = getActiveLimit(nowDate);
    const zoneLabel = getActiveZoneLabel(nowDate);
    const isViolating = state.hasAudioReading && state.currentDb > limit;

    // 1. Background video or standby slate
    let drewVideo = false;
    if (state.videoReady && els.cameraVideo.readyState >= 2) {
      drewVideo = state.camFitMode === 'contain'
        ? drawVideoContain(els.cameraVideo, cw, ch)
        : drawVideoCover(els.cameraVideo, cw, ch);
    }
    if (!drewVideo) {
      drawStandbyBackground(cw, ch, scale);
    }

    // Subtle top/bottom vignette for HUD legibility
    const topVig = ctx.createLinearGradient(0, 0, 0, ch * (isPortrait ? 0.24 : 0.28));
    topVig.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
    topVig.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = topVig;
    ctx.fillRect(0, 0, cw, ch * (isPortrait ? 0.24 : 0.28));

    const botVig = ctx.createLinearGradient(0, ch * 0.6, 0, ch);
    botVig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    botVig.addColorStop(1, 'rgba(0, 0, 0, 0.74)');
    ctx.fillStyle = botVig;
    ctx.fillRect(0, ch * 0.6, cw, ch * 0.4);

    const dateTimeStr = `${formatDateDDMMYYYY(nowDate)}  ${formatTimeHHMMSS(nowDate)}`;
    const locLines = getOverlayLocationLines();
    const showMiniMap = state.gpsDisplayMode === 'map_both' || state.gpsDisplayMode === 'map_addr';
    const dbText = state.hasAudioReading ? `${state.currentDb.toFixed(1)}` : '--.-';

    if (isPortrait) {
      // ---- PORTRAIT (9:16) STACKED HUD ----
      const innerW = cw - pad * 2;
      const mapSize = showMiniMap ? Math.round(96 * scale) : 0;
      const textAreaX = pad + (showMiniMap ? mapSize + Math.round(24 * scale) : Math.round(16 * scale));
      const textAreaW = pad + innerW - textAreaX - Math.round(14 * scale);

      // Card 1: Small Map Window (left) + Date, Time, Day/Night pill, optional REC, Location (right)
      const contentMinH = showMiniMap ? mapSize + Math.round(20 * scale) : 0;
      const c1H = Math.max(contentMinH, Math.round((50 + locLines.length * 24) * scale));
      drawRoundedRect(ctx, pad, pad, innerW, c1H, 12 * scale);
      ctx.fillStyle = 'rgba(7, 11, 18, 0.80)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.30)';
      ctx.lineWidth = Math.max(1, 1.5 * scale);
      ctx.stroke();

      if (showMiniMap) {
        drawMiniMapOnCanvas(pad + 10 * scale, pad + (c1H - mapSize) / 2, mapSize, mapSize, scale, nowMs);
      }

      const tx = textAreaX;
      let ty = pad + (showMiniMap ? 32 : 29) * scale;

      ctx.font = `700 ${Math.round((showMiniMap ? 18 : 21) * scale)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(truncateText(dateTimeStr, textAreaW - 68 * scale), tx, ty);

      // Day/Night Pill
      const badgeW = Math.round(58 * scale);
      const badgeH = Math.round(21 * scale);
      const bx = pad + innerW - badgeW - 12 * scale;
      const by = pad + 12 * scale;
      drawRoundedRect(ctx, bx, by, badgeW, badgeH, 6 * scale);
      ctx.fillStyle = period === 'day' ? 'rgba(245, 158, 11, 0.25)' : 'rgba(56, 189, 248, 0.25)';
      ctx.fill();
      ctx.font = `700 ${Math.round(11.5 * scale)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = period === 'day' ? '#fde68a' : '#bae6fd';
      ctx.textAlign = 'center';
      ctx.fillText(period === 'day' ? 'DAY' : 'NIGHT', bx + badgeW / 2, by + 14.5 * scale);

      // Selectable Geolocation Lines
      ctx.textAlign = 'left';
      for (const line of locLines) {
        ty += 24 * scale;
        if (line.kind === 'coords') {
          ctx.font = `500 ${Math.round(13.5 * scale)}px "JetBrains Mono", monospace`;
          ctx.fillStyle = '#7dd3fc';
        } else {
          ctx.font = `600 ${Math.round(14 * scale)}px "Inter", sans-serif`;
          ctx.fillStyle = '#f1f5f9';
        }
        ctx.fillText(truncateText(line.text, textAreaW), tx, ty);
      }

      // Optional REC line inside portrait card
      if (state.isRecording) {
        const blink = Math.floor(nowMs / 450) % 2 === 0;
        const recElapsed = formatDurationMMSS(nowMs - state.recordStartMs);
        const recLabel = `REC ${recElapsed}${state.recordTriggeredByAuto ? ' (AUTO)' : ''}`;
        const ry = pad + c1H - 14 * scale;
        ctx.beginPath();
        ctx.arc(tx + 6 * scale, ry - 4 * scale, 5 * scale, 0, Math.PI * 2);
        ctx.fillStyle = blink ? '#ef4444' : 'rgba(239, 68, 68, 0.35)';
        ctx.fill();
        ctx.font = `700 ${Math.round(13 * scale)}px "JetBrains Mono", monospace`;
        ctx.fillStyle = '#fecaca';
        ctx.textAlign = 'left';
        ctx.fillText(recLabel, tx + 17 * scale, ry);
      }

      // Card 2: dB Meter + Zone Limit + Violation Badge
      const c2Y = pad + c1H + Math.round(10 * scale);
      const c2H = Math.round((isViolating ? 98 : 82) * scale);
      drawRoundedRect(ctx, pad, c2Y, innerW, c2H, 12 * scale);
      ctx.fillStyle = isViolating ? 'rgba(56, 10, 14, 0.88)' : 'rgba(7, 11, 18, 0.78)';
      ctx.fill();
      ctx.strokeStyle = isViolating ? 'rgba(239, 68, 68, 0.92)' : 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = Math.max(1.5, (isViolating ? 2.5 : 1.5) * scale);
      ctx.stroke();

      // Big dB reading on left
      const dbX = pad + 16 * scale;
      ctx.textAlign = 'left';
      ctx.font = `700 ${Math.round(52 * scale)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = isViolating ? '#ff5f5f' : '#22c55e';
      ctx.fillText(dbText, dbX, c2Y + 56 * scale);
      const dbWidth = ctx.measureText(dbText).width;
      ctx.font = `600 ${Math.round(20 * scale)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = isViolating ? '#fca5a5' : '#86efac';
      ctx.fillText('dB', dbX + dbWidth + 8 * scale, c2Y + 54 * scale);

      // Zone / Limit + flashing Violation badge on right
      const rxP = pad + innerW - 16 * scale;
      ctx.textAlign = 'right';
      ctx.font = `600 ${Math.round(14 * scale)}px "Inter", sans-serif`;
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(truncateText(zoneLabel, innerW * 0.52), rxP, c2Y + 34 * scale);
      ctx.font = `700 ${Math.round(15 * scale)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = '#fca5a5';
      ctx.fillText(`LIMIT: ${limit} dB`, rxP, c2Y + 56 * scale);

      if (isViolating) {
        const flashOn = Math.floor(nowMs / 280) % 2 === 0;
        const vw = innerW - 32 * scale;
        const vh = 24 * scale;
        const vx = pad + 16 * scale;
        const vy = c2Y + c2H - vh - 8 * scale;
        drawRoundedRect(ctx, vx, vy, vw, vh, 6 * scale);
        ctx.fillStyle = flashOn ? '#dc2626' : '#7f1d1d';
        ctx.fill();
        ctx.font = `700 ${Math.round(13.5 * scale)}px "JetBrains Mono", monospace`;
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText('⚠ VIOLATION DETECTED', vx + vw / 2, vy + 17 * scale);
      }
    } else {
      // ---- LANDSCAPE (16:9) SIDE-BY-SIDE HUD ----
      const mapSize = showMiniMap ? Math.round(126 * scale) : 0;
      const tlW = Math.round((showMiniMap ? 560 : 455) * scale);
      const minMapCardH = showMiniMap ? mapSize + Math.round(20 * scale) : 0;
      const tlH = Math.max(minMapCardH, Math.round((52 + locLines.length * 23 + (state.isRecording ? 28 : 0)) * scale));
      drawRoundedRect(ctx, pad, pad, tlW, tlH, 12 * scale);
      ctx.fillStyle = 'rgba(7, 11, 18, 0.80)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.30)';
      ctx.lineWidth = Math.max(1, 1.5 * scale);
      ctx.stroke();

      if (showMiniMap) {
        drawMiniMapOnCanvas(pad + 10 * scale, pad + (tlH - mapSize) / 2, mapSize, mapSize, scale, nowMs);
      }

      const tx = pad + (showMiniMap ? mapSize + 24 : 16) * scale;
      const maxTextW = pad + tlW - tx - 14 * scale;
      let ty = pad + (showMiniMap ? 32 : 28) * scale;

      ctx.font = `700 ${Math.round((showMiniMap ? 20 : 22) * scale)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(truncateText(dateTimeStr, maxTextW - 72 * scale), tx, ty);

      // Day/Night Pill inside Top-Left
      const badgeW = Math.round(62 * scale);
      const badgeH = Math.round(22 * scale);
      const bx = pad + tlW - badgeW - 14 * scale;
      const by = pad + 11 * scale;
      drawRoundedRect(ctx, bx, by, badgeW, badgeH, 6 * scale);
      ctx.fillStyle = period === 'day' ? 'rgba(245, 158, 11, 0.25)' : 'rgba(56, 189, 248, 0.25)';
      ctx.fill();
      ctx.font = `700 ${Math.round(12 * scale)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = period === 'day' ? '#fde68a' : '#bae6fd';
      ctx.textAlign = 'center';
      ctx.fillText(period === 'day' ? 'DAY' : 'NIGHT', bx + badgeW / 2, by + 15 * scale);

      ctx.textAlign = 'left';
      for (const line of locLines) {
        ty += 24 * scale;
        if (line.kind === 'coords') {
          ctx.font = `500 ${Math.round(14 * scale)}px "JetBrains Mono", monospace`;
          ctx.fillStyle = '#7dd3fc';
        } else {
          ctx.font = `600 ${Math.round(14.5 * scale)}px "Inter", sans-serif`;
          ctx.fillStyle = '#f1f5f9';
        }
        ctx.fillText(truncateText(line.text, maxTextW), tx, ty);
      }

      if (state.isRecording) {
        ty += 26 * scale;
        const blink = Math.floor(nowMs / 450) % 2 === 0;
        ctx.beginPath();
        ctx.arc(tx + 7 * scale, ty - 5 * scale, 6 * scale, 0, Math.PI * 2);
        ctx.fillStyle = blink ? '#ef4444' : 'rgba(239, 68, 68, 0.35)';
        ctx.fill();

        const recElapsed = formatDurationMMSS(nowMs - state.recordStartMs);
        ctx.font = `700 ${Math.round(15 * scale)}px "JetBrains Mono", monospace`;
        ctx.fillStyle = '#fecaca';
        const autoTag = state.recordTriggeredByAuto ? ' (AUTO)' : '';
        ctx.fillText(`REC ${recElapsed}${autoTag}`, tx + 20 * scale, ty);
      }

      // Top-Right HUD: Current dB, Active Limit, Flashing VIOLATION Badge
      const trW = Math.round(310 * scale);
      const trH = Math.round((isViolating ? 132 : 96) * scale);
      const trX = cw - pad - trW;
      drawRoundedRect(ctx, trX, pad, trW, trH, 12 * scale);
      ctx.fillStyle = isViolating ? 'rgba(56, 10, 14, 0.86)' : 'rgba(7, 11, 18, 0.78)';
      ctx.fill();
      ctx.strokeStyle = isViolating ? 'rgba(239, 68, 68, 0.9)' : 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = Math.max(1.5, (isViolating ? 2.5 : 1.5) * scale);
      ctx.stroke();

      ctx.textAlign = 'right';
      ctx.font = `700 ${Math.round(48 * scale)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = isViolating ? '#ff5f5f' : '#22c55e';
      const rx = trX + trW - 18 * scale;
      ctx.fillText(dbText, rx - 48 * scale, pad + 54 * scale);

      ctx.font = `600 ${Math.round(20 * scale)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = isViolating ? '#fca5a5' : '#86efac';
      ctx.fillText('dB', rx, pad + 52 * scale);

      ctx.font = `600 ${Math.round(13.5 * scale)}px "Inter", sans-serif`;
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(`${zoneLabel}  ·  Limit: ${limit} dB`, rx, pad + 78 * scale);

      if (isViolating) {
        const flashOn = Math.floor(nowMs / 280) % 2 === 0;
        const vw = trW - 28 * scale;
        const vh = 30 * scale;
        const vx = trX + 14 * scale;
        const vy = pad + 90 * scale;
        drawRoundedRect(ctx, vx, vy, vw, vh, 7 * scale);
        ctx.fillStyle = flashOn ? '#dc2626' : '#7f1d1d';
        ctx.fill();
        ctx.font = `700 ${Math.round(14.5 * scale)}px "JetBrains Mono", monospace`;
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText('⚠ VIOLATION DETECTED', vx + vw / 2, vy + 20 * scale);
      }
    }

    // 4. BOTTOM GRAPH: Rolling 30-second dB chart
    const graphH = Math.round((isPortrait ? 196 : 156) * scale);
    const graphX = pad;
    const graphW = cw - pad * 2;
    const graphY = ch - pad - graphH;

    // 5. VIOLATION LOG BANNER (stamped above the graph if any violation occurred)
    if (state.violationEvents.length > 0 || state.sessionTotalViolationMs > 0) {
      const bannerH = Math.round(32 * scale);
      const bannerY = graphY - bannerH - Math.round(10 * scale);
      const bannerW = isPortrait ? graphW - (state.isLive ? Math.round(150 * scale) : 0) : Math.round(540 * scale);
      drawRoundedRect(ctx, graphX, bannerY, bannerW, bannerH, 8 * scale);
      ctx.fillStyle = isViolating ? 'rgba(153, 27, 27, 0.9)' : 'rgba(69, 26, 3, 0.85)';
      ctx.fill();
      ctx.strokeStyle = isViolating ? 'rgba(248, 113, 113, 0.85)' : 'rgba(245, 158, 11, 0.65)';
      ctx.lineWidth = Math.max(1, 1.5 * scale);
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.font = `700 ${Math.round((isPortrait ? 12 : 13.5) * scale)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = isViolating ? '#fee2e2' : '#fde68a';
      const bannerText = isPortrait
        ? `PEAK: ${state.sessionPeakDb.toFixed(1)} dB · VIOL: ${formatDurationMMSS(state.sessionTotalViolationMs)} · #${state.violationEvents.length}`
        : `PEAK: ${state.sessionPeakDb.toFixed(1)} dB  ·  VIOLATION DURATION: ${formatDurationMMSS(state.sessionTotalViolationMs)}  ·  EVENTS: ${state.violationEvents.length}`;
      ctx.fillText(truncateText(bannerText, bannerW - 24 * scale), graphX + 14 * scale, bannerY + 21 * scale);
    }

    // LIVE badge stamped cleanly on right above graph when broadcasting
    if (state.isLive) {
      const liveH = Math.round(32 * scale);
      const liveW = Math.round(140 * scale);
      const liveX = graphX + graphW - liveW;
      const liveY = graphY - liveH - Math.round(10 * scale);
      const blink = Math.floor(nowMs / 450) % 2 === 0;
      drawRoundedRect(ctx, liveX, liveY, liveW, liveH, 8 * scale);
      ctx.fillStyle = 'rgba(185, 28, 28, 0.94)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(254, 202, 202, 0.75)';
      ctx.lineWidth = Math.max(1, 1.5 * scale);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(liveX + 16 * scale, liveY + liveH / 2, 5 * scale, 0, Math.PI * 2);
      ctx.fillStyle = blink ? '#ffffff' : 'rgba(255, 255, 255, 0.35)';
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.font = `700 ${Math.round(13.5 * scale)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`LIVE ${formatDurationMMSS(nowMs - state.liveStartMs)}`, liveX + 28 * scale, liveY + 21 * scale);
    }

    // Graph background panel
    drawRoundedRect(ctx, graphX, graphY, graphW, graphH, 12 * scale);
    ctx.fillStyle = 'rgba(7, 11, 18, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = Math.max(1, 1.2 * scale);
    ctx.stroke();

    const plotLeft = graphX + 54 * scale;
    const plotRight = graphX + graphW - 18 * scale;
    const plotTop = graphY + 22 * scale;
    const plotBottom = graphY + graphH - 26 * scale;
    const plotW = plotRight - plotLeft;
    const plotH = plotBottom - plotTop;

    const dbToY = (db) => {
      const clamped = Math.max(DB_MIN_GRAPH, Math.min(DB_MAX_GRAPH, db));
      const ratio = (clamped - DB_MIN_GRAPH) / (DB_MAX_GRAPH - DB_MIN_GRAPH);
      return plotBottom - ratio * plotH;
    };

    // Horizontal grid lines
    const gridLevels = [30, 50, 70, 90, 110];
    ctx.font = `500 ${Math.round(11 * scale)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'right';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = Math.max(1, scale);
    for (const lvl of gridLevels) {
      const gy = dbToY(lvl);
      ctx.beginPath();
      ctx.moveTo(plotLeft, gy);
      ctx.lineTo(plotRight, gy);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(`${lvl}`, plotLeft - 8 * scale, gy + 4 * scale);
    }

    // Graph title & watermark
    ctx.textAlign = 'left';
    ctx.font = `600 ${Math.round(11.5 * scale)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(isPortrait ? 'dB HISTORY (30s)' : 'REAL-TIME dB HISTORY (LAST 30s)', plotLeft, graphY + 15 * scale);

    ctx.textAlign = 'right';
    ctx.font = `500 ${Math.round(11 * scale)}px "Inter", sans-serif`;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.8)';
    ctx.fillText(
      isPortrait ? 'NoiseWatch · Indicative Reading' : 'NoiseWatch Evidence Recorder · Indicative Reading',
      plotRight,
      graphY + 15 * scale
    );

    // X-axis labels
    ctx.textAlign = 'center';
    ctx.font = `500 ${Math.round(10.5 * scale)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#94a3b8';
    for (const secAgo of [30, 20, 10, 0]) {
      const x = plotRight - (secAgo / 30) * plotW;
      const lbl = secAgo === 0 ? 'NOW' : `-${secAgo}s`;
      ctx.fillText(lbl, x, graphY + graphH - 8 * scale);
    }

    // Horizontal dashed red legal threshold line
    const limitY = dbToY(limit);
    ctx.save();
    ctx.setLineDash([8 * scale, 6 * scale]);
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = Math.max(1.5, 2 * scale);
    ctx.beginPath();
    ctx.moveTo(plotLeft, limitY);
    ctx.lineTo(plotRight, limitY);
    ctx.stroke();
    ctx.restore();

    // Limit label pill on threshold line
    ctx.textAlign = 'right';
    ctx.font = `700 ${Math.round(11 * scale)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#fca5a5';
    ctx.fillText(`LIMIT ${limit} dB`, plotRight - 4 * scale, Math.max(plotTop + 11 * scale, limitY - 5 * scale));

    // Plot rolling 30s line colored green within limits / red exceeding limits
    if (state.history.length >= 2) {
      ctx.save();
      ctx.lineWidth = Math.max(2, 2.8 * scale);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      for (let i = 1; i < state.history.length; i++) {
        const prev = state.history[i - 1];
        const curr = state.history[i];

        const x1 = plotRight - ((nowMs - prev.t) / HISTORY_WINDOW_MS) * plotW;
        const x2 = plotRight - ((nowMs - curr.t) / HISTORY_WINDOW_MS) * plotW;
        if (x2 < plotLeft) continue;

        const y1 = dbToY(prev.db);
        const y2 = dbToY(curr.db);
        const segViolating = curr.db > limit || prev.db > limit;

        // Subtle area fill under segment
        ctx.beginPath();
        ctx.moveTo(Math.max(plotLeft, x1), plotBottom);
        ctx.lineTo(Math.max(plotLeft, x1), y1);
        ctx.lineTo(x2, y2);
        ctx.lineTo(x2, plotBottom);
        ctx.closePath();
        ctx.fillStyle = segViolating ? 'rgba(239, 68, 68, 0.16)' : 'rgba(34, 197, 94, 0.13)';
        ctx.fill();

        // Line stroke
        ctx.beginPath();
        ctx.moveTo(Math.max(plotLeft, x1), y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = segViolating ? '#ef4444' : '#22c55e';
        ctx.stroke();
      }

      // Live tip dot
      const latest = state.history[state.history.length - 1];
      const lx = plotRight;
      const ly = dbToY(latest.db);
      ctx.beginPath();
      ctx.arc(lx, ly, 4.5 * scale, 0, Math.PI * 2);
      ctx.fillStyle = latest.db > limit ? '#ff5f5f' : '#4ade80';
      ctx.fill();
      ctx.restore();
    }

    // Subtle red border pulse around entire frame when recording & violating
    if (state.isRecording && isViolating) {
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.75)';
      ctx.lineWidth = 6 * scale;
      ctx.strokeRect(3 * scale, 3 * scale, cw - 6 * scale, ch - 6 * scale);
    }

    requestAnimationFrame(renderFrame);
  }

  // ---- Video Recording (MediaRecorder) ----
  function chooseSupportedMimeType() {
    const candidates = [
      { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
      { mime: 'video/mp4', ext: 'mp4' },
      { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
      { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
      { mime: 'video/webm', ext: 'webm' },
    ];
    for (const c of candidates) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported(c.mime)) {
        return c;
      }
    }
    return { mime: 'video/webm', ext: 'webm' };
  }

  function startRecording(triggeredByAuto = false) {
    if (state.isRecording || !state.videoReady) return;

    const canvasStream = els.canvas.captureStream(30);
    const combinedTracks = [...canvasStream.getVideoTracks()];
    if (state.mediaStream) {
      const audioTracks = state.mediaStream.getAudioTracks();
      if (audioTracks.length > 0) {
        combinedTracks.push(audioTracks[0]);
      }
    }
    const combinedStream = new MediaStream(combinedTracks);

    const format = chooseSupportedMimeType();
    state.recordedMimeType = format.mime;
    state.recordedExt = format.ext;
    state.recordedChunks = [];

    const isHighBitrate = Math.max(els.canvas.width, els.canvas.height) >= 1920;
    let recorder;
    try {
      recorder = new MediaRecorder(combinedStream, {
        mimeType: format.mime,
        videoBitsPerSecond: isHighBitrate ? 5_000_000 : 3_000_000,
      });
    } catch {
      recorder = new MediaRecorder(combinedStream);
    }

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        state.recordedChunks.push(ev.data);
      }
    };

    recorder.onstop = finalizeRecording;

    state.mediaRecorder = recorder;
    state.isRecording = true;
    state.recordStartMs = performance.now();
    state.recordStartDate = new Date();
    state.recordTriggeredByAuto = triggeredByAuto;
    state.recordDbSum = 0;
    state.recordDbCount = 0;
    state.recordPeakDb = state.currentDb;

    recorder.start(250);

    els.btnStartRec.disabled = true;
    els.btnStopRec.disabled = false;
    els.btnSwitchCam.disabled = true;
    els.btnToggleOrientation.disabled = true;
    els.orientationButtons.forEach((b) => { b.disabled = true; });
    els.resSelect.disabled = true;
  }

  function stopRecording() {
    if (!state.isRecording || !state.mediaRecorder) return;
    state.isRecording = false;
    els.btnStopRec.disabled = true;
    try {
      state.mediaRecorder.stop();
    } catch (err) {
      console.error('Error stopping recorder:', err);
    }
  }

  function finalizeRecording() {
    const endDate = new Date();
    const startDate = state.recordStartDate || endDate;
    const durationMs = Math.max(0, endDate.getTime() - startDate.getTime());

    // Revoke previous object URL if any
    if (state.lastExport && state.lastExport.videoUrl) {
      URL.revokeObjectURL(state.lastExport.videoUrl);
    }

    const videoBlob = new Blob(state.recordedChunks, { type: state.recordedMimeType });
    const videoUrl = URL.createObjectURL(videoBlob);
    const fileStem = `NoiseWatch_${formatFileStamp(startDate)}`;
    const avgDb = state.recordDbCount > 0 ? state.recordDbSum / state.recordDbCount : state.currentDb;

    // Collect violations overlapping this recording window
    const recordingViolations = state.violationEvents
      .filter((ev) => ev.end.getTime() >= startDate.getTime() && ev.start.getTime() <= endDate.getTime())
      .slice()
      .reverse();

    const reportText = buildIncidentReport({
      startDate,
      endDate,
      durationMs,
      avgDb,
      peakDb: state.recordPeakDb,
      violations: recordingViolations,
    });

    state.lastExport = {
      videoUrl,
      videoBlob,
      reportText,
      fileStem,
      ext: state.recordedExt,
    };

    // Update Export Panel
    const recIsPortrait = els.canvas.height > els.canvas.width;
    els.exportPreview.classList.toggle('is-portrait', recIsPortrait);
    els.exportPreview.src = videoUrl;
    els.downloadVideoLabel.textContent = `Download Video (.${state.recordedExt})`;
    els.exportSummaryMeta.textContent = `${fileStem}.${state.recordedExt} · ${els.canvas.width}×${els.canvas.height} · ${formatBytes(videoBlob.size)} · ${formatDurationMMSS(durationMs)}`;
    els.exportStats.innerHTML = [
      `Frame:    ${els.canvas.width}×${els.canvas.height} (${recIsPortrait ? 'Vertical 9:16' : 'Landscape 16:9'})`,
      `Zone:     ${getActiveZoneLabel(startDate)}`,
      `Limit:    ${getActiveLimit(startDate)} dB`,
      `Peak dB:  ${state.recordPeakDb.toFixed(1)} dB`,
      `Avg dB:   ${avgDb.toFixed(1)} dB`,
      `Events:   ${recordingViolations.length} violation(s)`,
    ].join('<br>');

    els.exportPanel.hidden = false;
    els.exportPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    // Re-enable controls
    els.btnStartRec.disabled = false;
    els.btnStopRec.disabled = true;
    els.btnSwitchCam.disabled = false;
    els.btnToggleOrientation.disabled = false;
    els.orientationButtons.forEach((b) => { b.disabled = false; });
    els.resSelect.disabled = false;
    els.metricRecStatus.classList.remove('is-rec');
  }

  function buildIncidentReport({ startDate, endDate, durationMs, avgDb, peakDb, violations }) {
    const coordsStr = state.coords
      ? `${state.coords.lat.toFixed(6)}, ${state.coords.lon.toFixed(6)} (±${Math.round(state.coords.accuracy)} m)`
      : 'Not available / Offline';
    const addressStr = state.address || 'Not resolved (offline or unavailable)';
    const activePeriod = getActivePeriod(startDate);
    const activeLimit = getActiveLimit(startDate);
    const zoneName = getActiveZoneLabel(startDate);

    const lines = [
      '============================================================',
      'NOISEWATCH EVIDENCE RECORDER — INCIDENT SUMMARY REPORT',
      '============================================================',
      `Date:                 ${formatDateDDMMYYYY(startDate)}`,
      `Recording Start:      ${formatTimeHHMMSS(startDate)}`,
      `Recording End:        ${formatTimeHHMMSS(endDate)}`,
      `Total Duration:       ${formatDurationMMSS(durationMs)}`,
      `Frame / Orientation:  ${els.canvas.width}x${els.canvas.height} (${els.canvas.height > els.canvas.width ? 'Vertical 9:16' : 'Landscape 16:9'})`,
      `Trigger Mode:         ${state.recordTriggeredByAuto ? 'Auto-Record on Violation (>3s)' : 'Manual'}`,
      '------------------------------------------------------------',
      'LOCATION DETAILS',
      '------------------------------------------------------------',
      `GPS Coordinates:      ${coordsStr}`,
      `Address:              ${addressStr}`,
      `Overlay Selection:    ${state.gpsDisplayMode}${state.customLocation.trim() ? ` — ${state.customLocation.trim()}` : ''}`,
      '------------------------------------------------------------',
      'REGULATORY THRESHOLD & CALIBRATION',
      '------------------------------------------------------------',
      `Zone Category:        ${zoneName}`,
      `Time Schedule:        ${activePeriod === 'day' ? 'Daytime (06:00 - 22:00)' : 'Nighttime (22:00 - 06:00)'}${state.timeOverride !== 'auto' ? ' [Manual Override]' : ' [Auto-Detected]'}`,
      `Active Legal Limit:   ${activeLimit} dB`,
      `Calibration Offset:   ${state.calibrationOffset >= 0 ? '+' : ''}${state.calibrationOffset.toFixed(1)} dB`,
      '------------------------------------------------------------',
      'MEASUREMENT SUMMARY',
      '------------------------------------------------------------',
      `Peak dB Recorded:     ${peakDb.toFixed(1)} dB`,
      `Average dB Recorded:  ${avgDb.toFixed(1)} dB`,
      `Violation Events:     ${violations.length}`,
      '------------------------------------------------------------',
      'VIOLATION TIMESTAMPS',
      '------------------------------------------------------------',
    ];

    if (violations.length === 0) {
      lines.push('No noise limit violations occurred during this recording.');
    } else {
      violations.forEach((ev, idx) => {
        const clampedStart = ev.start < startDate ? startDate : ev.start;
        const clampedEnd = ev.end > endDate ? endDate : ev.end;
        const durSec = Math.max(0.1, (clampedEnd.getTime() - clampedStart.getTime()) / 1000).toFixed(1);
        lines.push(
          `${idx + 1}. ${formatTimeHHMMSS(clampedStart)} – ${formatTimeHHMMSS(clampedEnd)} | Duration: ${durSec}s | Peak: ${ev.peakDb.toFixed(1)} dB | Limit: ${ev.limitDb} dB`
        );
      });
    }

    lines.push(
      '------------------------------------------------------------',
      'DISCLAIMER',
      '------------------------------------------------------------',
      'Smartphone and computer microphones provide indicative decibel',
      'readings only due to hardware variance and uncalibrated gain',
      'curves. Official legal enforcement under CPCB / Noise Pollution',
      '(Regulation and Control) Rules requires calibrated Class-1 sound',
      'level meters operated by authorized personnel.',
      '============================================================'
    );

    return lines.join('\r\n');
  }

  // ---- Go Live Multistream (WebSocket -> stream_relay.py -> FFmpeg -> RTMPS) ----
  function syncGoLiveButtons() {
    const canToggle = state.videoReady && (state.isLive || state.relayConnected);
    els.btnGoLive.disabled = !canToggle;
    els.btnPanelGoLive.disabled = !canToggle;

    els.btnGoLive.classList.toggle('is-live', state.isLive);
    els.btnPanelGoLive.classList.toggle('is-live', state.isLive);
    els.goLiveBtnLabel.textContent = state.isLive ? 'End Live' : 'Go Live';
    els.panelGoLiveLabel.textContent = state.isLive ? 'Stop Live Stream' : 'Start Live Stream';
    els.liveStatsBar.hidden = !state.isLive;
  }

  function setRelayBadge(status, label, msg) {
    els.relayStatusBadge.textContent = label;
    els.relayStatusBadge.classList.remove('badge-google', 'badge-danger', 'badge-live');
    if (status === 'ready') els.relayStatusBadge.classList.add('badge-google');
    else if (status === 'live') els.relayStatusBadge.classList.add('badge-live');
    else if (status === 'error' || status === 'warn') els.relayStatusBadge.classList.add('badge-danger');
    if (msg) {
      els.relayStatusMsg.textContent = msg;
    }
  }

  function connectRelay() {
    if (state.relayWs && (state.relayWs.readyState === WebSocket.OPEN || state.relayWs.readyState === WebSocket.CONNECTING)) {
      if (state.relayWs.readyState === WebSocket.OPEN) {
        state.relayWs.send(JSON.stringify({ type: 'ping' }));
      }
      return;
    }

    setRelayBadge('idle', 'Checking...', 'Connecting to local relay (ws://127.0.0.1:8766)...');
    let ws;
    try {
      ws = new WebSocket(state.relayUrl);
    } catch {
      state.relayConnected = false;
      setRelayBadge('error', 'Offline', 'Start stream_relay.py (or start_live_server.bat) to go live.');
      syncGoLiveButtons();
      return;
    }

    ws.binaryType = 'arraybuffer';
    state.relayWs = ws;

    ws.onopen = () => {
      state.relayConnected = true;
      syncGoLiveButtons();
    };

    ws.onmessage = (ev) => {
      let data;
      try {
        data = JSON.parse(ev.data);
      } catch {
        return;
      }

      if (data.type === 'hello') {
        state.relayFfmpegFound = Boolean(data.ffmpegFound);
        if (state.relayFfmpegFound) {
          setRelayBadge('ready', 'Relay Ready', 'Connected to local relay — FFmpeg ready.');
        } else {
          setRelayBadge('warn', 'No FFmpeg', 'Relay connected, but FFmpeg is missing. Run: winget install Gyan.FFmpeg');
        }
        syncGoLiveButtons();
      } else if (data.type === 'status') {
        if (data.state === 'live') {
          state.isLive = true;
          state.liveStartMs = performance.now();
          setRelayBadge('live', 'LIVE', data.message || 'Streaming live.');
        } else if (data.state === 'error') {
          stopLiveRecorderOnly();
          state.isLive = false;
          setRelayBadge('error', 'Error', data.message || 'Stream error.');
        } else if (data.state === 'stopped') {
          stopLiveRecorderOnly();
          state.isLive = false;
          setRelayBadge(
            state.relayFfmpegFound ? 'ready' : 'warn',
            state.relayFfmpegFound ? 'Relay Ready' : 'No FFmpeg',
            data.message || 'Live stream stopped.'
          );
        }
        syncGoLiveButtons();
      } else if (data.type === 'stats') {
        state.liveBytesSent = data.bytesSent || 0;
        const mb = (state.liveBytesSent / (1024 * 1024)).toFixed(1);
        const up = formatDurationMMSS((data.uptimeSec || 0) * 1000);
        els.liveStatsText.textContent = `LIVE ${up} · ${mb} MB · ${data.targetsCount || 1} target(s)`;
      }
    };

    ws.onerror = () => {
      // Handled by onclose
    };

    ws.onclose = () => {
      stopLiveRecorderOnly();
      state.relayConnected = false;
      state.isLive = false;
      state.relayWs = null;
      setRelayBadge(
        'idle',
        'Relay Offline',
        'To go live, run start_live_server.bat (or: python stream_relay.py), then click Retry.'
      );
      syncGoLiveButtons();
    };
  }

  function collectStreamTargets() {
    const presetDefs = [
      { chk: 'chkStreamYT', key: 'keyStreamYT', platform: 'YouTube Live' },
      { chk: 'chkStreamIG', key: 'keyStreamIG', platform: 'Instagram Live' },
      { chk: 'chkStreamX', key: 'keyStreamX', platform: 'X Live' },
      { chk: 'chkStreamFB', key: 'keyStreamFB', platform: 'Facebook Live' },
    ];
    const targets = [];

    for (const def of presetDefs) {
      const chkEl = document.getElementById(def.chk);
      const keyEl = document.getElementById(def.key);
      if (chkEl && chkEl.checked && keyEl) {
        const key = keyEl.value.trim();
        const url = keyEl.dataset.url || '';
        if (key && url) {
          targets.push({ platform: def.platform, url, key });
        }
      }
    }

    const chkCustom = document.getElementById('chkStreamCustom');
    if (chkCustom && chkCustom.checked) {
      const url = (els.urlStreamCustom.value || '').trim();
      const key = (els.keyStreamCustom.value || '').trim();
      if (url && key) {
        targets.push({ platform: 'Custom RTMP', url, key });
      }
    }
    return targets;
  }

  function stopLiveRecorderOnly() {
    if (state.liveRecorder) {
      try {
        if (state.liveRecorder.state !== 'inactive') {
          state.liveRecorder.stop();
        }
      } catch {
        // ignore
      }
      state.liveRecorder = null;
    }
  }

  function startLiveStream() {
    if (!state.videoReady) {
      setRelayBadge('warn', 'No Camera', 'Enable Camera & Mic first before going live.');
      return;
    }
    if (!state.relayWs || state.relayWs.readyState !== WebSocket.OPEN) {
      connectRelay();
      setRelayBadge('error', 'Relay Offline', 'Local relay is not running. Start stream_relay.py and click Retry.');
      return;
    }
    if (!state.relayFfmpegFound) {
      setRelayBadge('warn', 'No FFmpeg', 'Install FFmpeg first (winget install Gyan.FFmpeg) and restart stream_relay.py.');
      return;
    }

    const targets = collectStreamTargets();
    if (targets.length === 0) {
      setRelayBadge('warn', 'Add Key', 'Check at least one platform and paste its stream key first.');
      document.getElementById('livePanel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    const bitrateKbps = Number(els.streamBitrateSelect.value) || 2500;
    state.relayWs.send(JSON.stringify({
      type: 'start',
      targets,
      width: els.canvas.width,
      height: els.canvas.height,
      fps: 30,
      bitrateKbps,
    }));

    const canvasStream = els.canvas.captureStream(30);
    const tracks = [...canvasStream.getVideoTracks()];
    if (state.mediaStream) {
      const audioTracks = state.mediaStream.getAudioTracks();
      if (audioTracks.length > 0) tracks.push(audioTracks[0]);
    }
    const stream = new MediaStream(tracks);

    const mimeCandidates = [
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9,opus',
      'video/webm',
    ];
    let mimeType = '';
    for (const m of mimeCandidates) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) {
        mimeType = m;
        break;
      }
    }

    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: bitrateKbps * 1000 })
      : new MediaRecorder(stream);

    recorder.ondataavailable = async (ev) => {
      if (!ev.data || ev.data.size === 0) return;
      if (state.relayWs && state.relayWs.readyState === WebSocket.OPEN) {
        const buf = await ev.data.arrayBuffer();
        state.relayWs.send(buf);
      }
    };

    state.liveRecorder = recorder;
    state.isLive = true;
    state.liveStartMs = performance.now();
    state.liveBytesSent = 0;
    recorder.start(250);
    syncGoLiveButtons();
  }

  function stopLiveStream() {
    stopLiveRecorderOnly();
    if (state.relayWs && state.relayWs.readyState === WebSocket.OPEN) {
      state.relayWs.send(JSON.stringify({ type: 'stop' }));
    }
    state.isLive = false;
    syncGoLiveButtons();
  }

  function toggleLiveStream() {
    if (state.isLive) stopLiveStream();
    else startLiveStream();
  }

  // ---- Clean Broadcast Mode (?broadcast=1 for OBS Browser Source) ----
  function toggleBroadcastMode(forceState) {
    const active = typeof forceState === 'boolean' ? forceState : !document.body.classList.contains('is-broadcast');
    document.body.classList.toggle('is-broadcast', active);
    let exitBtn = document.getElementById('broadcastExitBtn');
    if (active && !exitBtn) {
      exitBtn = document.createElement('button');
      exitBtn.id = 'broadcastExitBtn';
      exitBtn.type = 'button';
      exitBtn.className = 'btn btn-secondary btn-xs broadcast-exit-btn';
      exitBtn.textContent = 'Exit Clean Feed';
      exitBtn.addEventListener('click', () => toggleBroadcastMode(false));
      document.body.appendChild(exitBtn);
    } else if (!active && exitBtn) {
      exitBtn.remove();
    }
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || '');
        const comma = res.indexOf(',');
        resolve(comma >= 0 ? res.slice(comma + 1) : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  let snackbarTimer = null;
  function showSnackbar(message, durationMs = 3500) {
    const el = document.getElementById('m3Snackbar');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    clearTimeout(snackbarTimer);
    snackbarTimer = setTimeout(() => {
      el.hidden = true;
    }, durationMs);
  }

  async function saveOrDownloadBlob(blob, filename) {
    const cap = window.Capacitor;
    const isNative = Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());

    if (isNative && cap.Plugins && cap.Plugins.Filesystem) {
      try {
        showSnackbar(`Preparing ${filename}...`, 6000);
        const base64 = await blobToBase64(blob);
        const written = await cap.Plugins.Filesystem.writeFile({
          path: filename,
          data: base64,
          directory: 'CACHE',
        });
        if (cap.Plugins.Share) {
          await cap.Plugins.Share.share({
            title: filename,
            files: [written.uri],
            dialogTitle: 'Save or Share Evidence',
          });
          showSnackbar(`Ready — saved/shared ${filename}`);
        } else {
          showSnackbar(`Saved ${filename} to app cache`);
        }
        return;
      } catch (err) {
        console.warn('Capacitor save/share failed:', err);
        showSnackbar(`Save failed: ${err && err.message ? err.message : 'Unable to write file'}`, 5000);
        // Fall through to Web Share / anchor fallback
      }
    }

    if (navigator.share && navigator.canShare) {
      try {
        const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ title: filename, files: [file] });
          showSnackbar(`Shared ${filename}`);
          return;
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    const url = URL.createObjectURL(blob);
    triggerDownload(url, filename);
    showSnackbar(`Downloading ${filename}`);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function triggerDownload(url, filename) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // ---- Event Listeners ----
  els.btnEnableSensors.addEventListener('click', enableSensors);
  els.btnStartRec.addEventListener('click', () => startRecording(false));
  els.btnStopRec.addEventListener('click', stopRecording);
  els.btnGoLive.addEventListener('click', toggleLiveStream);
  els.btnPanelGoLive.addEventListener('click', toggleLiveStream);
  els.btnCheckRelay.addEventListener('click', connectRelay);
  els.btnBroadcastMode.addEventListener('click', () => toggleBroadcastMode(true));
  els.btnSwitchCam.addEventListener('click', switchCamera);
  els.btnRefreshGps.addEventListener('click', requestGpsLocation);

  els.btnSearchLocation.addEventListener('click', () => {
    clearTimeout(searchDebounceTimer);
    searchLocation(els.locationSearchInput.value, { autoSelectIfCoords: true });
  });

  els.btnClearSearch.addEventListener('click', () => {
    els.locationSearchInput.value = '';
    els.btnClearSearch.hidden = true;
    currentSearchItems = [];
    closeSearchResults();
    els.locationSearchInput.focus();
  });

  els.locationSearchInput.addEventListener('input', (e) => {
    scheduleLocationSearch(e.target.value);
  });

  els.locationSearchInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && !els.locationSearchResults.hidden && currentSearchItems.length > 0) {
      e.preventDefault();
      activeSearchIdx = (activeSearchIdx + 1) % currentSearchItems.length;
      updateActiveSearchHighlight();
    } else if (e.key === 'ArrowUp' && !els.locationSearchResults.hidden && currentSearchItems.length > 0) {
      e.preventDefault();
      activeSearchIdx = (activeSearchIdx - 1 + currentSearchItems.length) % currentSearchItems.length;
      updateActiveSearchHighlight();
    } else if (e.key === 'Escape') {
      closeSearchResults();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!els.locationSearchResults.hidden && currentSearchItems.length > 0) {
        const pick = currentSearchItems[Math.max(0, activeSearchIdx)];
        if (pick) {
          applySearchSelection(pick);
          return;
        }
      }
      clearTimeout(searchDebounceTimer);
      searchLocation(els.locationSearchInput.value, { autoSelectIfCoords: true });
    }
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-field')) {
      closeSearchResults();
    }
  });

  els.gpsDisplaySelect.addEventListener('change', (e) => {
    state.gpsDisplayMode = e.target.value;
  });

  els.customLocationInput.addEventListener('input', (e) => {
    state.customLocation = e.target.value;
  });

  els.btnSaveGoogleKey.addEventListener('click', () => {
    const key = els.googleApiKeyInput.value.trim();
    if (!key) {
      els.googleKeyStatus.textContent = 'Paste a valid Google Maps API key first.';
      return;
    }
    state.googleApiKey = key;
    try {
      localStorage.setItem(GOOGLE_KEY_STORAGE, key);
    } catch {
      // ignore storage errors
    }
    syncGoogleKeyUI('Key saved locally — refreshing current pin address...');
    if (state.coords) {
      reverseGeocode(state.coords.lat, state.coords.lon);
    }
  });

  els.btnClearGoogleKey.addEventListener('click', () => {
    state.googleApiKey = '';
    try {
      localStorage.removeItem(GOOGLE_KEY_STORAGE);
    } catch {
      // ignore storage errors
    }
    syncGoogleKeyUI('Key removed — back to free OpenStreetMap / Photon.');
    if (state.coords) {
      reverseGeocode(state.coords.lat, state.coords.lon);
    }
  });

  els.toggleAutoRecord.addEventListener('change', (e) => {
    state.autoRecordEnabled = e.target.checked;
    if (!state.autoRecordEnabled) {
      els.autoRecToast.hidden = true;
    }
  });

  els.zoneSelect.addEventListener('change', (e) => {
    state.zoneKey = e.target.value;
    els.customThresholdField.hidden = state.zoneKey !== 'custom';
    syncLimitUI();
  });

  els.customThresholdSlider.addEventListener('input', (e) => {
    state.customLimit = Number(e.target.value);
    els.customThresholdValue.textContent = `${state.customLimit} dB`;
    syncLimitUI();
  });

  els.segButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.timeOverride = btn.dataset.mode;
      els.segButtons.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-checked', String(active));
      });
      syncLimitUI();
    });
  });

  els.calOffsetSlider.addEventListener('input', (e) => {
    state.calibrationOffset = Number(e.target.value);
    const sign = state.calibrationOffset > 0 ? '+' : '';
    els.calOffsetValue.textContent = `${sign}${state.calibrationOffset.toFixed(1)} dB`;
  });

  els.btnResetCal.addEventListener('click', () => {
    state.calibrationOffset = 0;
    els.calOffsetSlider.value = '0';
    els.calOffsetValue.textContent = '0.0 dB';
  });

  els.resSelect.addEventListener('change', applyCanvasResolution);

  els.btnToggleCamFit.addEventListener('click', () => {
    state.camFitMode = state.camFitMode === 'contain' ? 'cover' : 'contain';
    els.camFitBtnLabel.textContent = state.camFitMode === 'contain' ? 'Cam: Fit' : 'Cam: Fill';
  });

  els.btnToggleOrientation.addEventListener('click', () => {
    if (state.isRecording) return;
    const current = getEffectiveOrientation();
    state.orientationMode = current === 'portrait' ? 'landscape' : 'portrait';
    syncOrientationUI();
  });

  els.orientationButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.isRecording) return;
      state.orientationMode = btn.dataset.orientation;
      syncOrientationUI();
    });
  });

  window.addEventListener('resize', () => {
    if (state.orientationMode === 'auto' && !state.isRecording) {
      syncOrientationUI();
    }
  });
  window.addEventListener('orientationchange', () => {
    if (state.orientationMode === 'auto' && !state.isRecording) {
      syncOrientationUI();
    }
  });

  els.btnClearLog.addEventListener('click', () => {
    state.violationEvents = state.activeViolation ? [state.activeViolation] : [];
    state.sessionTotalViolationMs = 0;
    state.sessionPeakDb = state.hasAudioReading ? state.currentDb : 0;
    renderViolationLog();
  });

  els.btnDownloadVideo.addEventListener('click', () => {
    if (!state.lastExport || !state.lastExport.videoBlob) return;
    saveOrDownloadBlob(state.lastExport.videoBlob, `${state.lastExport.fileStem}.${state.lastExport.ext}`);
  });

  els.btnDownloadReport.addEventListener('click', () => {
    if (!state.lastExport) return;
    const blob = new Blob([state.lastExport.reportText], { type: 'text/plain;charset=utf-8' });
    saveOrDownloadBlob(blob, `${state.lastExport.fileStem}_Report.txt`);
  });

  els.btnDismissExport.addEventListener('click', () => {
    els.exportPanel.hidden = true;
    els.exportPreview.pause();
  });

  // ---- Lock-Screen / Background Recovery (prevents WebView freeze on unlock) ----
  let resumeInFlight = false;
  async function handleAppResume() {
    if (document.visibilityState === 'hidden' || resumeInFlight) return;
    resumeInFlight = true;
    try {
      state.lastSampleTime = performance.now();

      if (state.audioContext && state.audioContext.state === 'suspended') {
        await state.audioContext.resume().catch(() => {});
      }

      if (state.mediaStream) {
        const tracks = state.mediaStream.getTracks();
        const anyEnded = tracks.length === 0 || tracks.some((t) => t.readyState === 'ended');
        if (anyEnded && state.videoReady) {
          await startMediaStream(state.facingMode).catch(() => {});
        } else if (els.cameraVideo.paused) {
          await els.cameraVideo.play().catch(() => {});
        }
      }
    } finally {
      resumeInFlight = false;
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      handleAppResume();
    }
  });
  window.addEventListener('focus', handleAppResume);
  window.addEventListener('pageshow', handleAppResume);

  // Update day/night indicator every 15 seconds in case time crosses 6 AM / 10 PM
  setInterval(syncLimitUI, 15_000);

  // ---- Camera Zoom (Hardware if supported, else smooth digital crop) ----
  const camZoomSlider = document.getElementById('camZoomSlider');
  const camZoomValue = document.getElementById('camZoomValue');
  const btnZoomReset = document.getElementById('btnZoomReset');

  async function applyCameraZoom(zoomVal) {
    const clamped = Math.max(1.0, Math.min(3.0, Number(zoomVal) || 1.0));
    state.camZoom = clamped;
    if (camZoomSlider) camZoomSlider.value = clamped.toFixed(1);
    if (camZoomValue) camZoomValue.textContent = `${clamped.toFixed(1)}×`;

    const videoTrack = state.mediaStream && state.mediaStream.getVideoTracks()[0];
    if (videoTrack && state.hwZoomSupported && typeof videoTrack.getCapabilities === 'function') {
      try {
        const caps = videoTrack.getCapabilities();
        if (caps && caps.zoom) {
          const hw = Math.max(caps.zoom.min, Math.min(caps.zoom.max, clamped));
          await videoTrack.applyConstraints({ advanced: [{ zoom: hw }] });
        }
      } catch {
        state.hwZoomSupported = false;
      }
    }
  }

  if (camZoomSlider) {
    camZoomSlider.addEventListener('input', (e) => applyCameraZoom(e.target.value));
  }
  if (btnZoomReset) {
    btnZoomReset.addEventListener('click', () => applyCameraZoom(1.0));
  }

  // ---- Material You Dynamic Color Theme ----
  const THEME_STORAGE_KEY = 'noisewatch_theme';
  function applyDynamicTheme(themeName) {
    const valid = ['blue', 'green', 'amber', 'coral', 'violet'];
    const name = valid.includes(themeName) ? themeName : 'blue';
    if (name === 'blue') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', name);
    }
    document.querySelectorAll('.swatch-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.theme === name);
    });
    try {
      localStorage.setItem(THEME_STORAGE_KEY, name);
    } catch {
      // ignore storage errors
    }
  }

  document.querySelectorAll('.swatch-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyDynamicTheme(btn.dataset.theme));
  });

  // ---- Material Design 3 Mobile Tabs ----
  function setActiveM3Tab(tabName) {
    const tabBtns = document.querySelectorAll('.m3-tab');
    const panels = document.querySelectorAll('.sidebar-column [data-tab-panel]');
    tabBtns.forEach((b) => {
      b.classList.toggle('is-active', b.dataset.tab === tabName);
    });
    panels.forEach((p) => {
      p.classList.toggle('is-tab-visible', p.dataset.tabPanel === tabName);
    });
    if (tabName === 'map' && state.mapInstance) {
      setTimeout(() => state.mapInstance.invalidateSize(), 120);
    }
  }

  document.querySelectorAll('.m3-tab').forEach((btn) => {
    btn.addEventListener('click', () => setActiveM3Tab(btn.dataset.tab));
  });

  // ---- Init ----
  try {
    applyDynamicTheme(localStorage.getItem(THEME_STORAGE_KEY) || 'blue');
  } catch {
    applyDynamicTheme('blue');
  }
  syncLimitUI();
  syncGoogleKeyUI();
  setActiveM3Tab('zones');
  applyCanvasResolution();
  initMapPicker();
  connectRelay();
  if (new URLSearchParams(window.location.search).get('broadcast') === '1') {
    toggleBroadcastMode(true);
  }
  requestAnimationFrame(renderFrame);
})();
