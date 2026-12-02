# SmartCane Wiring Guide

This wiring setup matches the exact pin constants defined in [`smart_cane.ino`](../firmware/smart_cane/smart_cane.ino):

- `TRIG_PIN = 25` (GPIO 25)
- `ECHO_PIN = 26` (GPIO 26)
- `BUZZER_PIN = 27` (GPIO 27 — editable via a single constant at the top of the firmware)

![SmartCane Wiring Diagram](./wiring-diagram.svg)

---

## Parts List

1. **ESP32 DevKit** (3.3V logic)
2. **HC-SR04 Ultrasonic Sensor** (5V standard version) — *or a 3.3V-compatible HC-SR04P / RCWL-1601*
3. **Active Buzzer** (3.3V–5V DC; 2-pin passive-looking active buzzer or 3-pin active buzzer module)
4. **Resistors for ECHO voltage divider** (required for standard 5V HC-SR04):
   - **1 × 1 kΩ** resistor (`R1`)
   - **1 × 2 kΩ** resistor (`R2`) *(or two 1 kΩ resistors in series)*
5. Breadboard and jumper wires

---

## Pin Connections Table

| Component | Component Pin | Connect To | Notes |
|---|---|---|---|
| **HC-SR04** | `VCC` | ESP32 `5V` / `VIN` | Supplies 5V from USB power |
| **HC-SR04** | `TRIG` | ESP32 `GPIO 25` | Direct wire (3.3V trigger works reliably on HC-SR04) |
| **HC-SR04** | `ECHO` | `1 kΩ` resistor (`R1`) → Node → ESP32 `GPIO 26` | **Never connect 5V ECHO directly to ESP32!** |
| **Voltage Divider** | Junction (Node) | ESP32 `GPIO 26` + `2 kΩ` resistor (`R2`) → `GND` | Scales 5V ECHO safely down to **3.33V** |
| **HC-SR04** | `GND` | ESP32 `GND` | Common ground |
| **Active Buzzer** | `+` (Long leg / `I/O`) | ESP32 `GPIO 27` | Change `BUZZER_PIN` in firmware if moved |
| **Active Buzzer** | `-` (Short leg / `GND`) | ESP32 `GND` | Common ground |

> **3-Pin Buzzer Module Note:** If your active buzzer board has 3 pins (`VCC`, `GND`, `I/O` or `S`), connect `VCC` to ESP32 `3V3`, `GND` to `GND`, and `I/O` to `GPIO 27`. Many 3-pin modules beep when `I/O` is `LOW`; if your buzzer stays ON when it should be silent, set `BUZZER_ACTIVE_HIGH = false` in [`smart_cane.ino`](../firmware/smart_cane/smart_cane.ino).

---

## Why the Voltage Divider on ECHO?

The standard **HC-SR04** outputs a **5V** pulse on its `ECHO` pin, while ESP32 GPIO pins are **3.3V only**. Connecting 5V directly to `GPIO 26` can damage the ESP32 over time.

With `R1 = 1 kΩ` and `R2 = 2 kΩ`:

```text
V_gpio = 5V × (2 kΩ / (1 kΩ + 2 kΩ)) = 5V × 0.667 = 3.33V  (Safe for ESP32)
```

### Easier Alternative: Use a 3.3V Ultrasonic Sensor
If you use a **3.3V-compatible** ultrasonic sensor such as **HC-SR04P** (often labeled `3V-5.5V` on the back) or **RCWL-1601**:
- Connect sensor `VCC` to ESP32 **`3V3`** (not `5V`/`VIN`).
- Connect sensor `ECHO` **directly** to ESP32 `GPIO 26` — no resistors needed.

---

## ASCII Breadboard Diagram

```text
  ESP32 DevKit                                  HC-SR04 (5V)
 +------------+                                +------------+
 |     5V/VIN |------------------------------->| VCC        |
 |            |                                |            |
 |    GPIO 25 |------------------------------->| TRIG       |
 |            |                                |            |
 |    GPIO 26 |<------+----[ R1: 1 kOhm ]------| ECHO       |
 |            |       |                        |            |
 |            |   [ R2: 2 kOhm ]               |            |
 |            |       |                        |            |
 |        GND |-------+----------------------->| GND        |
 +------------+       |                        +------------+
        |             |
        |             |                         Active Buzzer
        |             |                        +------------+
        |    GPIO 27 -+----------------------->| +  (Signal)|
        |                                      |            |
        +------------------------------------->| -  (GND)   |
                                               +------------+
```

---

## Quick Hardware Sanity Checks Before Powering On

1. Confirm `R1 (1 kΩ)` goes between `HC-SR04 ECHO` and `GPIO 26`, and `R2 (2 kΩ)` goes between `GPIO 26` and `GND`.
2. Confirm `VCC` on a 5V HC-SR04 goes to `5V/VIN` (not `3V3`, which makes readings unreliable on 5V-only HC-SR04 units).
3. Confirm the buzzer polarity (`+` leg to `GPIO 27`, `-` leg to `GND`).
4. Plug the ESP32 into your computer via USB. You should hear a quick **100 ms startup beep** as soon as the firmware boots!
