/**
 * SmartCane Core Logic (shared between browser PWA and Node.js tests)
 * --------------------------------------------------------------------
 * Keep BLE UUIDs and thresholds synchronized with:
 *   /firmware/smart_cane/smart_cane.ino
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SmartCaneCore = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Must match smart_cane.ino
  const BLE_DEVICE_NAME = 'SmartCane';
  const SERVICE_UUID = '4fafc201-1fb5-459e-8fcc-c5c9c331914b';
  const DISTANCE_CHAR_UUID = 'beb5483e-36e1-4688-b7f5-ea07361b26a8';
  const CONFIG_CHAR_UUID = 'a1e8f5b2-4c7d-4e9a-9b3f-1c2d3e4f5a6b';

  const DANGER_DISTANCE_CM = 50;
  const WARN_DISTANCE_CM = 100;
  const DEFAULT_ALERT_THRESHOLD_CM = 150;
  const MIN_THRESHOLD_CM = 50;
  const MAX_THRESHOLD_CM = 300;
  const MAX_SENSOR_RANGE_CM = 400;

  const REPEAT_COOLDOWN_DANGER_MS = 3000;
  const REPEAT_COOLDOWN_NORMAL_MS = 4500;
  const SIGNIFICANT_MOVE_CM = 40;
  const SIGNIFICANT_MOVE_COOLDOWN_MS = 1800;

  /**
   * Parses UTF-8 payload from DISTANCE_CHAR_UUID (e.g. "125" or "-1").
   * Returns integer cm, -1 for clear/out-of-range, or null if malformed.
   */
  function parseDistancePayload(rawText) {
    if (typeof rawText !== 'string') return null;
    const trimmed = rawText.trim();
    if (!/^-?\d+$/.test(trimmed)) return null;
    const value = parseInt(trimmed, 10);
    if (Number.isNaN(value)) return null;
    return value < 0 ? -1 : value;
  }

  /**
   * Parses JSON config payload from CONFIG_CHAR_UUID (e.g. '{"b":1,"t":150}').
   */
  function parseConfigPayload(rawText) {
    try {
      const obj = JSON.parse(rawText);
      const buzzerEnabled = typeof obj.b === 'number' ? obj.b !== 0 : true;
      let thresholdCm = typeof obj.t === 'number' ? Math.round(obj.t) : DEFAULT_ALERT_THRESHOLD_CM;
      thresholdCm = Math.max(MIN_THRESHOLD_CM, Math.min(MAX_THRESHOLD_CM, thresholdCm));
      return { buzzerEnabled, thresholdCm };
    } catch (_) {
      return null;
    }
  }

  /**
   * Serializes settings for CONFIG_CHAR_UUID write.
   */
  function encodeConfigPayload(buzzerEnabled, thresholdCm) {
    const t = Math.max(MIN_THRESHOLD_CM, Math.min(MAX_THRESHOLD_CM, Math.round(thresholdCm)));
    return JSON.stringify({ b: buzzerEnabled ? 1 : 0, t });
  }

  function cmToFeet(cm) {
    return cm / 30.48;
  }

  function formatFeetForSpeech(cm) {
    if (cm < 46) return '1 foot';
    const rounded = Math.round(cmToFeet(cm));
    const feet = Math.max(1, rounded);
    return `${feet} ${feet === 1 ? 'foot' : 'feet'}`;
  }

  function formatDistanceDisplay(cm, units) {
    if (cm === null || cm < 0) {
      return { primary: 'Clear', secondary: 'No obstacle within 400 cm' };
    }
    const feetStr = `${cmToFeet(cm).toFixed(1)} ft`;
    const cmStr = `${cm} cm`;
    if (units === 'cm') {
      return { primary: cmStr, secondary: feetStr };
    }
    return { primary: feetStr, secondary: cmStr };
  }

  /**
   * Maps distance (cm) + user threshold into an alert zone.
   */
  function classifyDistance(cm, thresholdCm = DEFAULT_ALERT_THRESHOLD_CM) {
    if (cm === null || cm < 0 || cm > thresholdCm) {
      return 'clear';
    }
    if (cm < DANGER_DISTANCE_CM) {
      return 'danger';
    }
    if (cm < WARN_DISTANCE_CM) {
      return 'warn';
    }
    return 'caution';
  }

  function buildAlertPhrase(cm, zone, units = 'feet') {
    if (zone === 'clear') {
      return 'Path clear';
    }
    if (zone === 'danger') {
      return 'Obstacle very close, stop';
    }
    const distWords = units === 'cm'
      ? `${cm} centimeters`
      : formatFeetForSpeech(cm);
    return `Obstacle detected ${distWords} in front`;
  }

  function createSpeechState() {
    return {
      lastSpokenZone: 'clear',
      lastSpokenAtMs: 0,
      lastSpokenCm: -1
    };
  }

  /**
   * Decides whether the app should speak now, preventing speech spam and stale queues.
   */
  function decideSpeechAlert(state, cm, settings, nowMs) {
    const zone = classifyDistance(cm, settings.thresholdCm);

    if (!settings.voiceEnabled) {
      return { speak: false, phrase: null, cancelPrevious: false, zone };
    }

    const elapsed = nowMs - state.lastSpokenAtMs;

    // 1. Transition back to clear: speak once when clearing an active obstacle
    if (zone === 'clear') {
      if (state.lastSpokenZone !== 'clear' && elapsed >= 800) {
        const phrase = buildAlertPhrase(cm, 'clear', settings.units);
        state.lastSpokenZone = 'clear';
        state.lastSpokenAtMs = nowMs;
        state.lastSpokenCm = -1;
        return { speak: true, phrase, cancelPrevious: true, zone };
      }
      return { speak: false, phrase: null, cancelPrevious: false, zone };
    }

    // 2. Immediate escalation to danger (<50 cm)
    if (zone === 'danger' && state.lastSpokenZone !== 'danger') {
      const phrase = buildAlertPhrase(cm, 'danger', settings.units);
      state.lastSpokenZone = 'danger';
      state.lastSpokenAtMs = nowMs;
      state.lastSpokenCm = cm;
      return { speak: true, phrase, cancelPrevious: true, zone };
    }

    // 3. Other zone transitions (e.g. clear -> caution, caution -> warn)
    if (zone !== state.lastSpokenZone) {
      // Avoid cutting off a "stop" warning too abruptly when stepping slightly back
      if (state.lastSpokenZone === 'danger' && elapsed < 1200) {
        return { speak: false, phrase: null, cancelPrevious: false, zone };
      }
      const phrase = buildAlertPhrase(cm, zone, settings.units);
      state.lastSpokenZone = zone;
      state.lastSpokenAtMs = nowMs;
      state.lastSpokenCm = cm;
      return { speak: true, phrase, cancelPrevious: true, zone };
    }

    // 4. Same obstacle zone persists: repeat on cooldown or significant movement
    const cooldown = zone === 'danger' ? REPEAT_COOLDOWN_DANGER_MS : REPEAT_COOLDOWN_NORMAL_MS;
    const movedSignificantly =
      state.lastSpokenCm >= 0 &&
      Math.abs(cm - state.lastSpokenCm) >= SIGNIFICANT_MOVE_CM &&
      elapsed >= SIGNIFICANT_MOVE_COOLDOWN_MS;

    if (elapsed >= cooldown || movedSignificantly) {
      const phrase = buildAlertPhrase(cm, zone, settings.units);
      state.lastSpokenZone = zone;
      state.lastSpokenAtMs = nowMs;
      state.lastSpokenCm = cm;
      return { speak: true, phrase, cancelPrevious: true, zone };
    }

    return { speak: false, phrase: null, cancelPrevious: false, zone };
  }

  /**
   * Computes average clearance for Scan Mode.
   * Out-of-range (-1) counts as MAX_SENSOR_RANGE_CM (400 cm) open space.
   */
  function averageClearance(samples) {
    if (!Array.isArray(samples) || samples.length === 0) return null;
    let sum = 0;
    for (const s of samples) {
      const clamped = (s === null || s < 0 || s > MAX_SENSOR_RANGE_CM) ? MAX_SENSOR_RANGE_CM : s;
      sum += clamped;
    }
    return Math.round(sum / samples.length);
  }

  /**
   * Compares left vs right sweep readings honestly.
   */
  function evaluateScan(leftSamples, rightSamples) {
    const leftAvgCm = averageClearance(leftSamples);
    const rightAvgCm = averageClearance(rightSamples);

    if (leftAvgCm === null || rightAvgCm === null) {
      return {
        leftAvgCm,
        rightAvgCm,
        recommendation: 'error',
        phrase: 'Scan did not receive enough sensor readings. Please try again.'
      };
    }

    if (leftAvgCm < DANGER_DISTANCE_CM && rightAvgCm < DANGER_DISTANCE_CM) {
      return {
        leftAvgCm,
        rightAvgCm,
        recommendation: 'blocked',
        phrase: 'Both sides look blocked, stop and check carefully.'
      };
    }

    if (leftAvgCm >= 320 && rightAvgCm >= 320) {
      return {
        leftAvgCm,
        rightAvgCm,
        recommendation: 'both-clear',
        phrase: 'Both sides look clear ahead.'
      };
    }

    if (Math.abs(leftAvgCm - rightAvgCm) < 25) {
      return {
        leftAvgCm,
        rightAvgCm,
        recommendation: 'similar',
        phrase: 'Both sides have similar clearance. Proceed carefully.'
      };
    }

    if (leftAvgCm > rightAvgCm) {
      return {
        leftAvgCm,
        rightAvgCm,
        recommendation: 'left',
        phrase: 'Left looks clearer, turn left to avoid the obstacle.'
      };
    }

    return {
      leftAvgCm,
      rightAvgCm,
      recommendation: 'right',
      phrase: 'Right looks clearer, turn right to avoid the obstacle.'
    };
  }

  return {
    BLE_DEVICE_NAME,
    SERVICE_UUID,
    DISTANCE_CHAR_UUID,
    CONFIG_CHAR_UUID,
    DANGER_DISTANCE_CM,
    WARN_DISTANCE_CM,
    DEFAULT_ALERT_THRESHOLD_CM,
    MIN_THRESHOLD_CM,
    MAX_THRESHOLD_CM,
    MAX_SENSOR_RANGE_CM,
    parseDistancePayload,
    parseConfigPayload,
    encodeConfigPayload,
    cmToFeet,
    formatFeetForSpeech,
    formatDistanceDisplay,
    classifyDistance,
    buildAlertPhrase,
    createSpeechState,
    decideSpeechAlert,
    averageClearance,
    evaluateScan
  };
}));
