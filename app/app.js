(function () {
  'use strict';

  const Core = window.SmartCaneCore;
  const STORAGE_KEY = 'smartcane_settings_v1';

  // DOM elements
  const alertBanner = document.getElementById('alert-banner');
  const alertTitle = document.getElementById('alert-title');
  const alertMessage = document.getElementById('alert-message');

  const connectionPill = document.getElementById('connection-pill');
  const connectionDetail = document.getElementById('connection-detail');
  const connectBtn = document.getElementById('connect-btn');
  const cancelReconnectBtn = document.getElementById('cancel-reconnect-btn');

  const distanceCard = document.getElementById('distance-card');
  const zoneBadge = document.getElementById('zone-badge');
  const primaryDistanceEl = document.getElementById('primary-distance');
  const secondaryDistanceEl = document.getElementById('secondary-distance');
  const proximityTrack = document.getElementById('proximity-bar-track');
  const proximityFill = document.getElementById('proximity-bar-fill');
  const lastSpokenText = document.getElementById('last-spoken-text');

  const scanBtn = document.getElementById('scan-btn');
  const scanCancelBtn = document.getElementById('scan-cancel-btn');
  const scanStatusEl = document.getElementById('scan-status');

  const voiceToggle = document.getElementById('voice-toggle');
  const buzzerToggle = document.getElementById('buzzer-toggle');
  const unitFeetBtn = document.getElementById('unit-feet-btn');
  const unitCmBtn = document.getElementById('unit-cm-btn');
  const thresholdSlider = document.getElementById('threshold-slider');
  const thresholdLabel = document.getElementById('threshold-label');
  const rateSlider = document.getElementById('rate-slider');
  const rateLabel = document.getElementById('rate-label');
  const testVoiceBtn = document.getElementById('test-voice-btn');

  // App state
  const settings = loadSettings();
  const speechState = Core.createSpeechState();
  const textDecoder = new TextDecoder('utf-8');
  const textEncoder = new TextEncoder();

  let bleDevice = null;
  let distanceChar = null;
  let configChar = null;
  let isConnected = false;
  let userRequestedDisconnect = false;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let configWriteTimer = null;
  let listenerAttachedDevices = new WeakSet();
  let attachedDistanceChars = new WeakSet();

  let latestDistanceCm = null;

  // Scan state
  let scanState = {
    active: false,
    phase: 'idle', // 'idle' | 'left' | 'right'
    collecting: false,
    leftSamples: [],
    rightSamples: [],
    timers: []
  };

  // --------------------------------------------------------------------------
  // Settings Persistence
  // --------------------------------------------------------------------------
  function loadSettings() {
    const defaults = {
      voiceEnabled: true,
      buzzerEnabled: true,
      units: 'feet',
      thresholdCm: Core.DEFAULT_ALERT_THRESHOLD_CM,
      speechRate: 1.0
    };
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return {
        voiceEnabled: typeof saved.voiceEnabled === 'boolean' ? saved.voiceEnabled : defaults.voiceEnabled,
        buzzerEnabled: typeof saved.buzzerEnabled === 'boolean' ? saved.buzzerEnabled : defaults.buzzerEnabled,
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
    voiceToggle.checked = settings.voiceEnabled;
    buzzerToggle.checked = settings.buzzerEnabled;

    const isFeet = settings.units === 'feet';
    unitFeetBtn.classList.toggle('active', isFeet);
    unitFeetBtn.setAttribute('aria-pressed', String(isFeet));
    unitCmBtn.classList.toggle('active', !isFeet);
    unitCmBtn.setAttribute('aria-pressed', String(!isFeet));

    thresholdSlider.value = String(settings.thresholdCm);
    const threshFt = Core.cmToFeet(settings.thresholdCm).toFixed(1);
    thresholdLabel.textContent = `${settings.thresholdCm} cm (${threshFt} ft)`;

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
      connectionPill.textContent = 'Connected';
      connectBtn.textContent = 'Disconnect SmartCane';
      connectBtn.classList.add('connected');
      connectBtn.disabled = false;
      cancelReconnectBtn.classList.add('hidden');
    } else if (mode === 'connecting') {
      connectionPill.classList.add('status-connecting');
      connectionPill.textContent = 'Connecting...';
      connectBtn.textContent = 'Connecting...';
      connectBtn.disabled = true;
    } else if (mode === 'reconnecting') {
      connectionPill.classList.add('status-connecting');
      connectionPill.textContent = 'Reconnecting...';
      connectBtn.textContent = 'Connect SmartCane';
      connectBtn.disabled = !bleSupported;
      cancelReconnectBtn.classList.remove('hidden');
    } else {
      connectionPill.classList.add('status-disconnected');
      connectionPill.textContent = 'Disconnected';
      connectBtn.textContent = 'Connect SmartCane';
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

    lastSpokenText.textContent = `"${phrase}"`;

    if (!('speechSynthesis' in window)) {
      return;
    }

    if (cancelPrevious) {
      window.speechSynthesis.cancel();
    }

    const utterance = new SpeechSynthesisUtterance(phrase);
    utterance.rate = settings.speechRate;
    utterance.pitch = 1.0;
    utterance.lang = 'en-US';
    window.speechSynthesis.speak(utterance);
  }

  // --------------------------------------------------------------------------
  // Distance Display & Alert Pipeline
  // --------------------------------------------------------------------------
  function updateDistanceUI(cm, zone) {
    const formatted = Core.formatDistanceDisplay(cm, settings.units);
    primaryDistanceEl.textContent = formatted.primary;
    secondaryDistanceEl.textContent = formatted.secondary;

    distanceCard.className = `card distance-card zone-${zone}`;
    zoneBadge.textContent = zone.toUpperCase();

    // Proximity bar: 0% when clear (>400cm or -1), 100% when touching (<=10cm)
    let closenessPct = 0;
    if (cm !== null && cm >= 0) {
      const clamped = Math.max(10, Math.min(Core.MAX_SENSOR_RANGE_CM, cm));
      closenessPct = Math.round(((Core.MAX_SENSOR_RANGE_CM - clamped) / (Core.MAX_SENSOR_RANGE_CM - 10)) * 100);
    }

    proximityFill.style.width = `${closenessPct}%`;
    proximityTrack.setAttribute('aria-valuenow', String(closenessPct));
    proximityTrack.setAttribute(
      'aria-valuetext',
      cm === null || cm < 0 ? 'Path clear' : `${formatted.primary}, zone ${zone}`
    );
  }

  function handleDistanceReading(cm) {
    latestDistanceCm = cm;
    const zone = Core.classifyDistance(cm, settings.thresholdCm);
    updateDistanceUI(cm, zone);

    // Record samples when Scan Mode is actively sampling
    if (scanState.active && scanState.collecting) {
      if (scanState.phase === 'left') {
        scanState.leftSamples.push(cm);
      } else if (scanState.phase === 'right') {
        scanState.rightSamples.push(cm);
      }
      return; // Pause normal obstacle chatter while scanning
    }

    if (scanState.active) {
      return;
    }

    const decision = Core.decideSpeechAlert(speechState, cm, settings, Date.now());
    if (decision.speak) {
      speak(decision.phrase, decision.cancelPrevious);
    }
  }

  // --------------------------------------------------------------------------
  // Web Bluetooth Connection & Sync
  // --------------------------------------------------------------------------
  function checkBluetoothSupport() {
    if (!('bluetooth' in navigator)) {
      showBanner(
        'Web Bluetooth Not Supported Here',
        'This browser does not support Web Bluetooth (for example iOS Safari or Firefox). Please open this app in Google Chrome on Android or Desktop over HTTPS.'
      );
      connectBtn.disabled = true;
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
      console.warn('Failed to write config to SmartCane:', err);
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

    setConnectionUI('connected', `Connected to ${device.name || Core.BLE_DEVICE_NAME}. Receiving live distance.`);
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
      setConnectionUI('disconnected', 'Could not auto-reconnect. Tap Connect SmartCane to try again.');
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
      setConnectionUI('disconnected', 'Disconnected from SmartCane. Cane buzzer continues working locally.');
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
      setConnectionUI('connecting', 'Opening Bluetooth device picker...');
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
        showBanner('Bluetooth Connection Error', err ? err.message : 'Unknown Bluetooth error.');
      }
      // Allow re-picking a different device next time if initial connect failed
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

  function cancelScan(reasonText) {
    clearScanTimers();
    scanState.active = false;
    scanState.phase = 'idle';
    scanState.collecting = false;
    scanBtn.disabled = false;
    scanCancelBtn.classList.add('hidden');
    scanStatusEl.textContent = reasonText || 'Scan cancelled.';
  }

  function startScanMode() {
    if (!isConnected) {
      const msg = 'Connect your SmartCane before scanning.';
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

    scanStatusEl.textContent = 'Step 1/2: Sweep the cane to your LEFT...';
    speak('Sweep the cane to your left', true);

    // Wait 800ms for user to start sweeping left, then record for 2400ms
    const t1 = setTimeout(() => {
      if (!scanState.active) return;
      scanState.collecting = true;
      scanStatusEl.textContent = 'Step 1/2: Measuring left clearance...';
    }, 800);

    const t2 = setTimeout(() => {
      if (!scanState.active) return;
      scanState.collecting = false;
      scanState.phase = 'right';
      scanStatusEl.textContent = 'Step 2/2: Now sweep the cane to your RIGHT...';
      speak('Now sweep the cane to your right', true);
    }, 3200);

    // Wait 800ms for user to move to right side, then record for 2400ms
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

      const summary = result.leftAvgCm !== null && result.rightAvgCm !== null
        ? `Left avg: ${result.leftAvgCm} cm | Right avg: ${result.rightAvgCm} cm — ${result.phrase}`
        : result.phrase;
      scanStatusEl.textContent = summary;
      speak(result.phrase, true);
    }, 6400);

    scanState.timers.push(t1, t2, t3, t4);
  }

  // --------------------------------------------------------------------------
  // Event Listeners
  // --------------------------------------------------------------------------
  connectBtn.addEventListener('click', handleConnectButtonClick);

  cancelReconnectBtn.addEventListener('click', () => {
    userRequestedDisconnect = true;
    stopReconnectLoop();
    setConnectionUI('disconnected', 'Auto-reconnect stopped. Tap Connect SmartCane when ready.');
  });

  scanBtn.addEventListener('click', startScanMode);
  scanCancelBtn.addEventListener('click', () => cancelScan('Scan cancelled by user.'));

  voiceToggle.addEventListener('change', (e) => {
    settings.voiceEnabled = e.target.checked;
    saveSettings();
    if (!settings.voiceEnabled && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    } else if (settings.voiceEnabled) {
      speak('Voice alerts enabled', true);
    }
  });

  buzzerToggle.addEventListener('change', (e) => {
    settings.buzzerEnabled = e.target.checked;
    saveSettings();
    scheduleConfigWrite();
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
      showBanner('Speech Not Supported', 'Your browser does not support the Web Speech API.');
      return;
    }
    speak('SmartCane voice check. Obstacle detected 4 feet in front.', true, true);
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
