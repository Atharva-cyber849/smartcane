'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Core = require('../app/core.js');

const ROOT = path.resolve(__dirname, '..');

test('Cross-file consistency: UUIDs, device name, and pin numbers match across firmware, app, and docs', () => {
  const firmware = fs.readFileSync(path.join(ROOT, 'firmware/smart_cane/smart_cane.ino'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const wiring = fs.readFileSync(path.join(ROOT, 'docs/WIRING.md'), 'utf8');

  for (const [label, value] of [
    ['BLE_DEVICE_NAME', Core.BLE_DEVICE_NAME],
    ['SERVICE_UUID', Core.SERVICE_UUID],
    ['DISTANCE_CHAR_UUID', Core.DISTANCE_CHAR_UUID],
    ['CONFIG_CHAR_UUID', Core.CONFIG_CHAR_UUID]
  ]) {
    assert.ok(firmware.includes(value), `Firmware missing ${label}: ${value}`);
    assert.ok(readme.includes(value), `README missing ${label}: ${value}`);
  }

  for (const pinDecl of ['TRIG_PIN   = 25', 'ECHO_PIN   = 26', 'BUZZER_PIN = 27']) {
    assert.ok(firmware.includes(pinDecl), `Firmware missing ${pinDecl}`);
  }
  for (const pinText of ['GPIO 25', 'GPIO 26', 'GPIO 27']) {
    assert.ok(wiring.includes(pinText), `WIRING.md missing ${pinText}`);
    assert.ok(readme.includes(pinText), `README.md missing ${pinText}`);
  }
});

test('Payload parsing and config encoding fit safely within 20-byte BLE MTU', () => {
  assert.equal(Core.parseDistancePayload('125'), 125);
  assert.equal(Core.parseDistancePayload(' -1\n'), -1);
  assert.equal(Core.parseDistancePayload('0'), 0);
  assert.equal(Core.parseDistancePayload('abc'), null);
  assert.equal(Core.parseDistancePayload(''), null);

  const encoded = Core.encodeConfigPayload(false, 999);
  assert.ok(Buffer.byteLength(encoded, 'utf8') <= 20, `Config payload too large: ${encoded}`);
  assert.deepEqual(Core.parseConfigPayload(encoded), {
    buzzerEnabled: false,
    thresholdCm: 300
  });

  const encodedLow = Core.encodeConfigPayload(true, 10);
  assert.deepEqual(Core.parseConfigPayload(encodedLow), {
    buzzerEnabled: true,
    thresholdCm: 50
  });
});

test('Distance conversion, formatting, and zone classification', () => {
  assert.equal(Core.formatFeetForSpeech(30), '1 foot');
  assert.equal(Core.formatFeetForSpeech(122), '4 feet');
  assert.equal(Core.classifyDistance(-1, 150), 'clear');
  assert.equal(Core.classifyDistance(151, 150), 'clear');
  assert.equal(Core.classifyDistance(150, 150), 'caution');
  assert.equal(Core.classifyDistance(99, 150), 'warn');
  assert.equal(Core.classifyDistance(49, 150), 'danger');

  const displayFt = Core.formatDistanceDisplay(122, 'feet');
  assert.equal(displayFt.primary, '4.0 ft');
  assert.equal(displayFt.secondary, '122 cm');

  const displayClear = Core.formatDistanceDisplay(-1, 'cm');
  assert.equal(displayClear.primary, 'Clear');
});

test('Speech spam control: prevents chatter, escalates immediately, speaks Path clear once', () => {
  const state = Core.createSpeechState();
  const settings = { voiceEnabled: true, units: 'feet', thresholdCm: 150 };

  // Initially clear -> stay silent
  let d = Core.decideSpeechAlert(state, -1, settings, 1000);
  assert.equal(d.speak, false);

  // Obstacle appears at 122 cm (~4 ft) -> speaks immediately
  d = Core.decideSpeechAlert(state, 122, settings, 2000);
  assert.equal(d.speak, true);
  assert.equal(d.phrase, 'Obstacle detected 4 feet in front');

  // Same zone 500ms later -> suppressed (spam control)
  d = Core.decideSpeechAlert(state, 118, settings, 2500);
  assert.equal(d.speak, false);

  // Sudden jump to <50 cm -> immediate escalation with cancelPrevious
  d = Core.decideSpeechAlert(state, 35, settings, 2700);
  assert.equal(d.speak, true);
  assert.equal(d.cancelPrevious, true);
  assert.equal(d.phrase, 'Obstacle very close, stop');

  // Still in danger after 1s -> suppressed until 3s cooldown
  d = Core.decideSpeechAlert(state, 32, settings, 3700);
  assert.equal(d.speak, false);

  // After 3s cooldown in danger -> repeats
  d = Core.decideSpeechAlert(state, 32, settings, 5800);
  assert.equal(d.speak, true);
  assert.equal(d.phrase, 'Obstacle very close, stop');

  // Path clears -> speaks "Path clear" once
  d = Core.decideSpeechAlert(state, -1, settings, 6700);
  assert.equal(d.speak, true);
  assert.equal(d.phrase, 'Path clear');

  // Still clear -> silent
  d = Core.decideSpeechAlert(state, -1, settings, 12000);
  assert.equal(d.speak, false);
});

test('Scan Mode compares left vs right honestly', () => {
  const leftClearer = Core.evaluateScan([220, 240, -1], [70, 80, 75]);
  assert.equal(leftClearer.recommendation, 'left');
  assert.match(leftClearer.phrase, /Left looks clearer/);

  const rightClearer = Core.evaluateScan([60, 65], [180, 200]);
  assert.equal(rightClearer.recommendation, 'right');
  assert.match(rightClearer.phrase, /Right looks clearer/);

  const bothBlocked = Core.evaluateScan([30, 35], [40, 25]);
  assert.equal(bothBlocked.recommendation, 'blocked');
  assert.match(bothBlocked.phrase, /Both sides look blocked/);

  const bothClear = Core.evaluateScan([-1, 360], [-1, -1]);
  assert.equal(bothClear.recommendation, 'both-clear');

  const empty = Core.evaluateScan([], [100]);
  assert.equal(empty.recommendation, 'error');
});
