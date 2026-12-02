(function () {
  'use strict';

  const Core = window.SmartCaneCore;
  const STORAGE_KEY = 'smartcane_settings_v1';

  // Header & error banner elements
  const alertBanner = document.getElementById('alert-banner');
  const alertTitle = document.getElementById('alert-title');
  const alertMessage = document.getElementById('alert-message');
  const connectionPill = document.getElementById('connection-pill');
  const connectionPillText = document.getElementById('connection-pill-text');
  const headerThresholdBadge = document.getElementById('header-threshold-badge');
  const headerSpeakBtn = document.getElementById('header-speak-btn');

  // Dominant live obstacle card
  const obstacleAlertCard = document.getElementById('obstacle-alert');
  const alertZoneSvg = document.getElementById('alert-zone-svg');
  const zoneEyebrow = document.getElementById('zone-eyebrow');
  const zoneHeadline = document.getElementById('zone-headline');
  const zoneSubline = document.getElementById('zone-subline');

  // Main action & proximity card
  const deviceNameLabel = document.getElementById('device-name-label');
  const primaryDistanceEl = document.getElementById('primary-distance');
  const secondaryDistanceEl = document.getElementById('secondary-distance');
  const distanceHeroTitle = document.getElementById('distance-hero-title');
  const connectionDetail = document.getElementById('connection-detail');
  const proximityTrack = document.getElementById('proximity-bar-track');
  const proximityFill = document.getElementById('proximity-bar-fill');
  const proximityPctLabel = document.getElementById('proximity-pct-label');
  const lastSpokenText = document.getElementById('last-spoken-text');
  const connectBtn = document.getElementById('connect-btn');
  const connectBtnLabel = document.getElementById('connect-btn-label');
  const cancelReconnectBtn = document.getElementById('cancel-reconnect-btn');
  const repeatBtn = document.getElementById('repeat-btn');

  // Synced quick & settings toggles
  const buzzerToggleQuick = document.getElementById('buzzer-toggle-quick');
  const voiceToggleQuick = document.getElementById('voice-toggle-quick');
  const buzzerToggleSettings = document.getElementById('buzzer-toggle-settings');
  const voiceToggleSettings = document.getElementById('voice-toggle-settings');
  const darkThemeToggle = document.getElementById('dark-theme-toggle');

  // Scan Mode elements
  const scanBtn = document.getElementById('scan-btn');
  const scanCancelBtn = document.getElementById('scan-cancel-btn');
  const scanStatusEl = document.getElementById('scan-status');
  const scanStepLeft = document.getElementById('scan-step-left');
  const scanStepRight = document.getElementById('scan-step-right');
  const scanLeftVal = document.getElementById('scan-left-val');
  const scanRightVal = document.getElementById('scan-right-val');

  // Settings elements
  const unitFeetBtn = document.getElementById('unit-feet-btn');
  const unitCmBtn = document.getElementById('unit-cm-btn');
  const thresholdSlider = document.getElementById('threshold-slider');
  const thresholdLabel = document.getElementById('threshold-label');
  const rateSlider = document.getElementById('rate-slider');
  const rateLabel = document.getElementById('rate-label');
  const testVoiceBtn = document.getElementById('test-voice-btn');

  // Camera Vision elements
  const cameraVideo = document.getElementById('camera-video');
  const cameraOverlay = document.getElementById('camera-overlay');
  const cameraPlaceholder = document.getElementById('camera-placeholder');
  const cameraModelStatus = document.getElementById('camera-model-status');
  const cameraDetectionsList = document.getElementById('camera-detections-list');
  const cameraConfSlider = document.getElementById('camera-conf-slider');
  const cameraConfLabel = document.getElementById('camera-conf-label');
  const cameraVoiceToggle = document.getElementById('camera-voice-toggle');
  const cameraToggleBtn = document.getElementById('camera-toggle-btn');
  const cameraToggleLabel = document.getElementById('camera-toggle-label');
  const cameraFlipBtn = document.getElementById('camera-flip-btn');

  // Navigation tabs
  const navTabs = document.querySelectorAll('.nav-tab');
  const tabViews = {
    live: document.getElementById('view-live'),
    camera: document.getElementById('view-camera'),
    scan: document.getElementById('view-scan'),
    cane: document.getElementById('view-cane'),
    safety: document.getElementById('view-safety')
  };

  // App state
  const settings = loadSettings();
  const speechState = Core.createSpeechState();
  const visionSpeechState = Core.createVisionSpeechState();
  const textDecoder = new TextDecoder('utf-8');
  const textEncoder = new TextEncoder();

  let cameraActive = false;
  let cameraSpeakObjects = true;
  let visionDetector = null;

  let bleDevice = null;
  let distanceChar = null;
  let configChar = null;
  let isConnected = false;
  let userRequestedDisconnect = false;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let configWriteTimer = null;
  const listenerAttachedDevices = new WeakSet();
  const attachedDistanceChars = new WeakSet();

  let latestDistanceCm = null;
  let lastSpokenPhrase = '';

  const scanState = {
    active: false,
    phase: 'idle',
    collecting: false,
    leftSamples: [],
    rightSamples: [],
    timers: []
  };

  const ZONE_ICONS = {
    clear: '<path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z" fill="currentColor"/>',
    caution: '<path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z" fill="currentColor"/>',
    warn: '<path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z" fill="currentColor"/>',
    danger: '<path d="M15.73 3H8.27L3 8.27v7.46L8.27 21h7.46L21 15.73V8.27L15.73 3zM12 17.3c-.72 0-1.3-.58-1.3-1.3s.58-1.3 1.3-1.3 1.3.58 1.3 1.3-.58 1.3-1.3 1.3zm1-4.3h-2V7h2v6z" fill="currentColor"/>'
  };

  // --------------------------------------------------------------------------
  // Tab Navigation
  // --------------------------------------------------------------------------
  function switchTab(tabKey) {
    if (!tabViews[tabKey]) return;

    Object.keys(tabViews).forEach((key) => {
      tabViews[key].classList.toggle('hidden', key !== tabKey);
    });

    navTabs.forEach((btn) => {
      const active = btn.dataset.tab === tabKey;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
  }

  navTabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.tab);
    });
  });

  // --------------------------------------------------------------------------
  // Settings Persistence & UI Sync
  // --------------------------------------------------------------------------
  function loadSettings() {
    const defaults = {
      voiceEnabled: true,
      buzzerEnabled: true,
      darkTheme: false,
      units: 'feet',
      thresholdCm: Core.DEFAULT_ALERT_THRESHOLD_CM,
      speechRate: 1.0
    };
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return {
        voiceEnabled: typeof saved.voiceEnabled === 'boolean' ? saved.voiceEnabled : defaults.voiceEnabled,
        buzzerEnabled: typeof saved.buzzerEnabled === 'boolean' ? saved.buzzerEnabled : defaults.buzzerEnabled,
        darkTheme: typeof saved.darkTheme === 'boolean' ? saved.darkTheme : defaults.darkTheme,
        units: saved.units === 'cm' ? 'cm' : 'feet',
        thresholdCm: typeof saved.thresholdCm === 'number'
          ? Math.max(Core.MIN_THRESHOLD_CM, Math.min(Core.MAX_THRESHOLD_CM, saved.thresholdCm))
          : defaults.thresholdCm,
        speechRate: typeof saved.speechRate === 'number'
          ? Math.max(0.7, Math.min(1.5, saved.speechRate))
          : defaults.speechRate
      };
    } catch (_) {
      return defaults;
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (_) {
      // Ignore storage errors in private browsing
    }
  }

  function applySettingsToUI() {
    document.body.classList.toggle('dark', settings.darkTheme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', settings.darkTheme ? '#0F1415' : '#F6FAFB');
    }

    voiceToggleQuick.checked = settings.voiceEnabled;
    voiceToggleSettings.checked = settings.voiceEnabled;
    buzzerToggleQuick.checked = settings.buzzerEnabled;
    buzzerToggleSettings.checked = settings.buzzerEnabled;
    darkThemeToggle.checked = settings.darkTheme;

    const isFeet = settings.units === 'feet';
    unitFeetBtn.classList.toggle('active', isFeet);
    unitFeetBtn.setAttribute('aria-pressed', String(isFeet));
    unitCmBtn.classList.toggle('active', !isFeet);
    unitCmBtn.setAttribute('aria-pressed', String(!isFeet));

    thresholdSlider.value = String(settings.thresholdCm);
    const threshFt = Core.cmToFeet(settings.thresholdCm).toFixed(1);
    thresholdLabel.textContent = `${settings.thresholdCm} cm (${threshFt} ft)`;
    headerThresholdBadge.textContent = isFeet ? `${threshFt} ft` : `${settings.thresholdCm} cm`;

    rateSlider.value = String(settings.speechRate);
    rateLabel.textContent = `${settings.speechRate.toFixed(1)}x`;
  }

  // --------------------------------------------------------------------------
  // Banner & Connection Status Helpers
  // --------------------------------------------------------------------------
  function showBanner(title, message) {
    alertTitle.textContent = title;
    alertMessage.textContent = message;
    alertBanner.classList.remove('hidden');
  }

  function hideBanner() {
    alertBanner.classList.add('hidden');
  }

  function setConnectionUI(mode, detailText) {
    const bleSupported = 'bluetooth' in navigator;
    connectionPill.className = 'status-pill';
    connectBtn.classList.remove('connected');

    if (mode === 'connected') {
      connectionPill.classList.add('status-connected');
      connectionPillText.textContent = 'Cane connected';
      connectBtnLabel.textContent = 'Disconnect cane';
      connectBtn.classList.add('connected');
      connectBtn.disabled = false;
      cancelReconnectBtn.classList.add('hidden');
    } else if (mode === 'connecting') {
      connectionPill.classList.add('status-connecting');
      connectionPillText.textContent = 'Connecting...';
      connectBtnLabel.textContent = 'Connecting...';
      connectBtn.disabled = true;
    } else if (mode === 'reconnecting') {
      connectionPill.classList.add('status-connecting');
      connectionPillText.textContent = 'Reconnecting...';
      connectBtnLabel.textContent = 'Connect cane';
      connectBtn.disabled = !bleSupported;
      cancelReconnectBtn.classList.remove('hidden');
    } else {
      connectionPill.classList.add('status-disconnected');
      connectionPillText.textContent = 'Cane disconnected';
      connectBtnLabel.textContent = 'Connect cane';
      connectBtn.disabled = !bleSupported;
      cancelReconnectBtn.classList.add('hidden');
    }

    if (detailText) {
      connectionDetail.textContent = detailText;
    }
  }

  // --------------------------------------------------------------------------
  // Speech Synthesis (Never queues stale phrases)
  // --------------------------------------------------------------------------
  function speak(phrase, cancelPrevious = true, forceSpeak = false) {
    if (!phrase) return;
    if (!forceSpeak && !settings.voiceEnabled) return;

    lastSpokenPhrase = phrase;
    lastSpokenText.textContent = `"${phrase}"`;

    if (!('speechSynthesis' in window)) return;

    if (cancelPrevious) {
      window.speechSynthesis.cancel();
    }

    const utterance = new SpeechSynthesisUtterance(phrase);
    utterance.rate = settings.speechRate;
    utterance.pitch = 1.0;
    utterance.lang = 'en-US';
    window.speechSynthesis.speak(utterance);
  }

  function repeatCurrentAlert() {
    if (latestDistanceCm !== null) {
      const zone = Core.classifyDistance(latestDistanceCm, settings.thresholdCm);
      const phrase = Core.buildAlertPhrase(latestDistanceCm, zone, settings.units);
      speak(phrase, true, true);
      return;
    }
    if (lastSpokenPhrase) {
      speak(lastSpokenPhrase, true, true);
      return;
    }
    speak('Cane is not connected yet. Tap Connect cane.', true, true);
  }

  // --------------------------------------------------------------------------
  // Live Distance Display & Alert Pipeline
  // --------------------------------------------------------------------------
  function updateDistanceUI(cm, zone) {
    const formatted = Core.formatDistanceDisplay(cm, settings.units);
    primaryDistanceEl.textContent = formatted.primary;
    secondaryDistanceEl.textContent = formatted.secondary;

    obstacleAlertCard.className = `alert-card zone-${zone}`;
    alertZoneSvg.innerHTML = ZONE_ICONS[zone] || ZONE_ICONS.clear;

    if (zone === 'danger') {
      zoneEyebrow.textContent = 'Immediate obstacle';
      zoneHeadline.textContent = 'Stop — very close';
      zoneSubline.textContent = `${formatted.primary} ahead`;
      distanceHeroTitle.textContent = 'Obstacle < 50 cm';
    } else if (zone === 'warn') {
      zoneEyebrow.textContent = 'Close obstacle';
      zoneHeadline.textContent = 'Obstacle getting closer';
      zoneSubline.textContent = `${formatted.primary} ahead`;
      distanceHeroTitle.textContent = `${formatted.primary} ahead`;
    } else if (zone === 'caution') {
      zoneEyebrow.textContent = 'Obstacle detected';
      zoneHeadline.textContent = 'Caution ahead';
      zoneSubline.textContent = `${formatted.primary} ahead`;
      distanceHeroTitle.textContent = `${formatted.primary} ahead`;
    } else {
      zoneEyebrow.textContent = 'Path status';
      zoneHeadline.textContent = 'Path clear';
      zoneSubline.textContent = `Clear past ${settings.thresholdCm} cm`;
      distanceHeroTitle.textContent = 'No obstacle in range';
    }

    let closenessPct = 0;
    if (cm !== null && cm >= 0) {
      const clamped = Math.max(10, Math.min(Core.MAX_SENSOR_RANGE_CM, cm));
      closenessPct = Math.round(((Core.MAX_SENSOR_RANGE_CM - clamped) / (Core.MAX_SENSOR_RANGE_CM - 10)) * 100);
    }

    proximityFill.style.width = `${closenessPct}%`;
    proximityFill.className = `proximity-fill zone-${zone}-fill`;
    proximityPctLabel.textContent = `${closenessPct}%`;
    proximityTrack.setAttribute('aria-valuenow', String(closenessPct));
    proximityTrack.setAttribute(
      'aria-valuetext',
      cm === null || cm < 0 ? 'Path clear' : `${formatted.primary}, ${zone} zone`
    );
  }

  function handleDistanceReading(cm) {
    latestDistanceCm = cm;
    const zone = Core.classifyDistance(cm, settings.thresholdCm);
    updateDistanceUI(cm, zone);

    if (scanState.active && scanState.collecting) {
      if (scanState.phase === 'left') {
        scanState.leftSamples.push(cm);
      } else if (scanState.phase === 'right') {
        scanState.rightSamples.push(cm);
      }
      return;
    }

    if (scanState.active) return;

    const decision = Core.decideSpeechAlert(speechState, cm, settings, Date.now());
    if (decision.speak) {
      speak(decision.phrase, decision.cancelPrevious);
    }
  }

  // --------------------------------------------------------------------------
  // Web Bluetooth Connection & Config Sync
  // --------------------------------------------------------------------------
  function checkBluetoothSupport() {
    if (!('bluetooth' in navigator)) {
      showBanner(
        'Web Bluetooth not supported here',
        'This browser does not support Web Bluetooth (for example iOS Safari or Firefox). Please open this app in Google Chrome on Android or Desktop over HTTPS.'
      );
      setConnectionUI('disconnected', 'Web Bluetooth unavailable in this browser.');
      return false;
    }
    return true;
  }

  async function writeConfigToCane() {
    if (!isConnected || !configChar) return;
    try {
      const payload = Core.encodeConfigPayload(settings.buzzerEnabled, settings.thresholdCm);
      await configChar.writeValue(textEncoder.encode(payload));
    } catch (err) {
      console.warn('Failed to write config to cane:', err);
    }
  }

  function scheduleConfigWrite() {
    if (configWriteTimer) clearTimeout(configWriteTimer);
    configWriteTimer = setTimeout(() => {
      writeConfigToCane();
    }, 150);
  }

  function onDistanceCharacteristicChanged(event) {
    const value = event.target.value;
    const text = textDecoder.decode(value);
    const cm = Core.parseDistancePayload(text);
    if (cm !== null) {
      handleDistanceReading(cm);
    }
  }

  async function connectToGattServer(device) {
    setConnectionUI('connecting', `Connecting to ${device.name || Core.BLE_DEVICE_NAME}...`);

    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(Core.SERVICE_UUID);

    distanceChar = await service.getCharacteristic(Core.DISTANCE_CHAR_UUID);
    configChar = await service.getCharacteristic(Core.CONFIG_CHAR_UUID);

    if (!attachedDistanceChars.has(distanceChar)) {
      distanceChar.addEventListener('characteristicvaluechanged', onDistanceCharacteristicChanged);
      attachedDistanceChars.add(distanceChar);
    }
    await distanceChar.startNotifications();

    isConnected = true;
    reconnectAttempts = 0;
    hideBanner();

    deviceNameLabel.textContent = device.name || Core.BLE_DEVICE_NAME;
    setConnectionUI('connected', 'Receiving live obstacle readings over Bluetooth.');
    await writeConfigToCane();
    speak('SmartCane connected', true);
  }

  function stopReconnectLoop() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    reconnectAttempts = 0;
  }

  function scheduleAutoReconnect() {
    if (userRequestedDisconnect || !bleDevice) return;
    if (reconnectAttempts >= 12) {
      setConnectionUI('disconnected', 'Could not auto-reconnect. Tap Connect cane to try again.');
      return;
    }

    reconnectAttempts += 1;
    const delayMs = Math.min(10000, reconnectAttempts * 2000);
    setConnectionUI('reconnecting', `Connection lost. Reconnecting in ${Math.round(delayMs / 1000)}s (attempt ${reconnectAttempts}/12)...`);

    reconnectTimer = setTimeout(async () => {
      if (userRequestedDisconnect || !bleDevice || isConnected) return;
      try {
        await connectToGattServer(bleDevice);
      } catch (err) {
        console.warn('Auto-reconnect attempt failed:', err);
        scheduleAutoReconnect();
      }
    }, delayMs);
  }

  function handleUnexpectedDisconnect() {
    isConnected = false;
    distanceChar = null;
    configChar = null;

    if (userRequestedDisconnect) {
      setConnectionUI('disconnected', 'Disconnected. Local cane buzzer continues working.');
      return;
    }

    speak('Cane disconnected', true);
    scheduleAutoReconnect();
  }

  async function handleConnectButtonClick() {
    if (!checkBluetoothSupport()) return;

    if (isConnected && bleDevice && bleDevice.gatt.connected) {
      userRequestedDisconnect = true;
      stopReconnectLoop();
      bleDevice.gatt.disconnect();
      return;
    }

    userRequestedDisconnect = false;
    stopReconnectLoop();

    try {
      setConnectionUI('connecting', 'Opening Bluetooth picker...');
      if (!bleDevice) {
        bleDevice = await navigator.bluetooth.requestDevice({
          filters: [
            { name: Core.BLE_DEVICE_NAME },
            { services: [Core.SERVICE_UUID] }
          ],
          optionalServices: [Core.SERVICE_UUID]
        });

        if (!listenerAttachedDevices.has(bleDevice)) {
          bleDevice.addEventListener('gattserverdisconnected', handleUnexpectedDisconnect);
          listenerAttachedDevices.add(bleDevice);
        }
      }

      await connectToGattServer(bleDevice);
    } catch (err) {
      isConnected = false;
      if (err && err.name === 'NotFoundError') {
        setConnectionUI('disconnected', 'No cane selected. Make sure SmartCane is powered on and nearby.');
      } else {
        setConnectionUI('disconnected', 'Connection failed. Check Bluetooth permissions and try again.');
        showBanner('Bluetooth connection error', err ? err.message : 'Unknown Bluetooth error.');
      }
      if (!bleDevice || !bleDevice.gatt.connected) {
        bleDevice = null;
      }
    }
  }

  // --------------------------------------------------------------------------
  // Honest Direction Guidance: Scan Mode
  // --------------------------------------------------------------------------
  function clearScanTimers() {
    for (const t of scanState.timers) {
      clearTimeout(t);
    }
    scanState.timers = [];
  }

  function resetScanStepBoxes() {
    scanStepLeft.className = 'scan-step-box';
    scanStepRight.className = 'scan-step-box';
    scanLeftVal.textContent = '-- cm';
    scanRightVal.textContent = '-- cm';
  }

  function cancelScan(reasonText) {
    clearScanTimers();
    scanState.active = false;
    scanState.phase = 'idle';
    scanState.collecting = false;
    scanBtn.disabled = false;
    scanCancelBtn.classList.add('hidden');
    resetScanStepBoxes();
    scanStatusEl.textContent = reasonText || 'Scan cancelled.';
  }

  function startScanMode() {
    if (!isConnected) {
      const msg = 'Connect your cane before scanning.';
      scanStatusEl.textContent = msg;
      speak(msg, true);
      return;
    }

    if (scanState.active) return;

    scanState.active = true;
    scanState.phase = 'left';
    scanState.collecting = false;
    scanState.leftSamples = [];
    scanState.rightSamples = [];

    scanBtn.disabled = true;
    scanCancelBtn.classList.remove('hidden');
    resetScanStepBoxes();
    scanStepLeft.classList.add('active-step');

    scanStatusEl.textContent = 'Step 1/2: Sweep the cane to your left...';
    speak('Sweep the cane to your left', true);

    const t1 = setTimeout(() => {
      if (!scanState.active) return;
      scanState.collecting = true;
      scanStatusEl.textContent = 'Step 1/2: Measuring left clearance...';
    }, 800);

    const t2 = setTimeout(() => {
      if (!scanState.active) return;
      scanState.collecting = false;
      const leftAvg = Core.averageClearance(scanState.leftSamples);
      scanLeftVal.textContent = leftAvg !== null ? `${leftAvg} cm` : '-- cm';
      scanStepLeft.className = 'scan-step-box done-step';
      scanStepRight.classList.add('active-step');

      scanState.phase = 'right';
      scanStatusEl.textContent = 'Step 2/2: Now sweep the cane to your right...';
      speak('Now sweep the cane to your right', true);
    }, 3200);

    const t3 = setTimeout(() => {
      if (!scanState.active) return;
      scanState.collecting = true;
      scanStatusEl.textContent = 'Step 2/2: Measuring right clearance...';
    }, 4000);

    const t4 = setTimeout(() => {
      if (!scanState.active) return;
      const result = Core.evaluateScan(scanState.leftSamples, scanState.rightSamples);
      scanState.active = false;
      scanState.phase = 'idle';
      scanState.collecting = false;
      scanBtn.disabled = false;
      scanCancelBtn.classList.add('hidden');

      scanStepRight.className = 'scan-step-box done-step';
      scanLeftVal.textContent = result.leftAvgCm !== null ? `${result.leftAvgCm} cm` : '-- cm';
      scanRightVal.textContent = result.rightAvgCm !== null ? `${result.rightAvgCm} cm` : '-- cm';

      scanStatusEl.textContent = result.phrase;
      speak(result.phrase, true);
    }, 6400);

    scanState.timers.push(t1, t2, t3, t4);
  }

  // --------------------------------------------------------------------------
  // Shared Toggle Handlers
  // --------------------------------------------------------------------------
  function setVoiceEnabled(enabled) {
    settings.voiceEnabled = enabled;
    saveSettings();
    applySettingsToUI();
    if (!enabled && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    } else if (enabled) {
      speak('Voice cues enabled', true);
    }
  }

  function setBuzzerEnabled(enabled) {
    settings.buzzerEnabled = enabled;
    saveSettings();
    applySettingsToUI();
    scheduleConfigWrite();
  }

  // --------------------------------------------------------------------------
  // Mobile Camera Object Detection (YOLOv8 Custom / COCO-SSD)
  // --------------------------------------------------------------------------
  function renderDetectionsList(detections) {
    cameraDetectionsList.innerHTML = '';
    if (!detections || detections.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'label-md muted-text';
      empty.textContent = cameraActive ? 'Scanning view — no objects above confidence threshold.' : 'No objects detected yet.';
      cameraDetectionsList.appendChild(empty);
      return;
    }

    detections.slice(0, 5).forEach((det, idx) => {
      const row = document.createElement('div');
      row.className = idx === 0 ? 'detection-chip primary-detection' : 'detection-chip';

      const left = document.createElement('div');
      left.className = 'header-col';

      const nameEl = document.createElement('strong');
      nameEl.className = 'label-lg';
      nameEl.textContent = det.label;

      const dirEl = document.createElement('span');
      dirEl.className = 'label-md muted-text';
      const centerX = (det.bbox[0] + det.bbox[2]) / 2;
      dirEl.textContent = Core.getHorizontalZone(centerX);

      left.appendChild(nameEl);
      left.appendChild(dirEl);

      const scoreEl = document.createElement('span');
      scoreEl.className = 'mono-md tabular-nums';
      scoreEl.textContent = `${Math.round(det.score * 100)}%`;

      row.appendChild(left);
      row.appendChild(scoreEl);
      cameraDetectionsList.appendChild(row);
    });
  }

  function ensureVisionDetector() {
    if (visionDetector) return visionDetector;
    const Vision = window.SmartCaneVision;
    visionDetector = new Vision.VisionDetector({
      video: cameraVideo,
      canvas: cameraOverlay,
      onStatus: (msg) => {
        cameraModelStatus.textContent = msg;
      },
      onDetections: (detections) => {
        renderDetectionsList(detections);
        if (!cameraActive || !cameraSpeakObjects || scanState.active) return;

        const decision = Core.decideVisionSpeech(
          visionSpeechState,
          detections,
          {
            voiceEnabled: settings.voiceEnabled,
            latestDistanceCm,
            units: settings.units,
            thresholdCm: settings.thresholdCm
          },
          Date.now()
        );
        if (decision.speak && decision.phrase) {
          if (!('speechSynthesis' in window) || !window.speechSynthesis.speaking) {
            speak(decision.phrase, true);
          }
        }
      },
      onError: (err) => {
        cameraModelStatus.textContent = `Camera detector error: ${err && err.message ? err.message : 'Unknown error'}`;
      }
    });
    return visionDetector;
  }

  function setCameraButtonUI(active, busyText = '') {
    cameraToggleBtn.classList.toggle('connected', active);
    if (busyText) {
      cameraToggleBtn.disabled = true;
      cameraToggleLabel.textContent = busyText;
      return;
    }
    cameraToggleBtn.disabled = false;
    cameraToggleLabel.textContent = active ? 'Stop camera' : 'Start camera';
  }

  async function toggleCamera() {
    const detector = ensureVisionDetector();

    if (cameraActive) {
      detector.stop();
      cameraActive = false;
      cameraPlaceholder.classList.remove('hidden');
      setCameraButtonUI(false);
      cameraModelStatus.textContent = 'Camera stopped.';
      return;
    }

    try {
      setCameraButtonUI(false, 'Starting camera...');
      cameraPlaceholder.classList.add('hidden');
      await detector.start();
      cameraActive = true;
      setCameraButtonUI(true);
    } catch (err) {
      cameraActive = false;
      cameraPlaceholder.classList.remove('hidden');
      setCameraButtonUI(false);
      const msg = err && err.message ? err.message : 'Could not start camera. Check camera permissions and HTTPS.';
      cameraModelStatus.textContent = msg;
      showBanner('Camera error', msg);
    }
  }

  // --------------------------------------------------------------------------
  // Event Listeners
  // --------------------------------------------------------------------------
  connectBtn.addEventListener('click', handleConnectButtonClick);
  repeatBtn.addEventListener('click', repeatCurrentAlert);
  headerSpeakBtn.addEventListener('click', repeatCurrentAlert);

  cancelReconnectBtn.addEventListener('click', () => {
    userRequestedDisconnect = true;
    stopReconnectLoop();
    setConnectionUI('disconnected', 'Auto-reconnect stopped. Tap Connect cane when ready.');
  });

  scanBtn.addEventListener('click', startScanMode);
  scanCancelBtn.addEventListener('click', () => cancelScan('Scan cancelled by user.'));

  cameraToggleBtn.addEventListener('click', toggleCamera);

  cameraFlipBtn.addEventListener('click', async () => {
    if (!cameraActive || !visionDetector) return;
    try {
      setCameraButtonUI(true, 'Switching camera...');
      await visionDetector.flipCamera();
      setCameraButtonUI(true);
    } catch (err) {
      setCameraButtonUI(true);
      cameraModelStatus.textContent = err && err.message ? err.message : 'Could not switch camera.';
    }
  });

  cameraConfSlider.addEventListener('input', (e) => {
    const pct = parseInt(e.target.value, 10);
    cameraConfLabel.textContent = `${pct}%`;
    if (visionDetector) {
      visionDetector.setConfidenceThreshold(pct / 100);
    }
  });

  cameraVoiceToggle.addEventListener('change', (e) => {
    cameraSpeakObjects = e.target.checked;
  });

  voiceToggleQuick.addEventListener('change', (e) => setVoiceEnabled(e.target.checked));
  voiceToggleSettings.addEventListener('change', (e) => setVoiceEnabled(e.target.checked));
  buzzerToggleQuick.addEventListener('change', (e) => setBuzzerEnabled(e.target.checked));
  buzzerToggleSettings.addEventListener('change', (e) => setBuzzerEnabled(e.target.checked));

  darkThemeToggle.addEventListener('change', (e) => {
    settings.darkTheme = e.target.checked;
    saveSettings();
    applySettingsToUI();
  });

  unitFeetBtn.addEventListener('click', () => {
    settings.units = 'feet';
    saveSettings();
    applySettingsToUI();
    if (latestDistanceCm !== null) {
      updateDistanceUI(latestDistanceCm, Core.classifyDistance(latestDistanceCm, settings.thresholdCm));
    }
  });

  unitCmBtn.addEventListener('click', () => {
    settings.units = 'cm';
    saveSettings();
    applySettingsToUI();
    if (latestDistanceCm !== null) {
      updateDistanceUI(latestDistanceCm, Core.classifyDistance(latestDistanceCm, settings.thresholdCm));
    }
  });

  thresholdSlider.addEventListener('input', (e) => {
    settings.thresholdCm = parseInt(e.target.value, 10);
    saveSettings();
    applySettingsToUI();
    scheduleConfigWrite();
    if (latestDistanceCm !== null) {
      updateDistanceUI(latestDistanceCm, Core.classifyDistance(latestDistanceCm, settings.thresholdCm));
    }
  });

  rateSlider.addEventListener('input', (e) => {
    settings.speechRate = parseFloat(e.target.value);
    saveSettings();
    applySettingsToUI();
  });

  testVoiceBtn.addEventListener('click', () => {
    if (!('speechSynthesis' in window)) {
      showBanner('Speech not supported', 'Your browser does not support the Web Speech API.');
      return;
    }
    speak('SmartCane voice cue check. Obstacle detected 4 feet in front.', true, true);
  });

  // --------------------------------------------------------------------------
  // Initialization & PWA Service Worker
  // --------------------------------------------------------------------------
  applySettingsToUI();
  checkBluetoothSupport();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('Service worker registration failed:', err);
      });
    });
  }
})();
