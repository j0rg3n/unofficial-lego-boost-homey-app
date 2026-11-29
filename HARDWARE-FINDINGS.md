# Hardware findings — LEGO Boost Move Hub

Captured with the BLE probe (`probe/Probe.ts`, see the `hardware-probe` skill) on one Move Hub through a Homey Pro, 2026-11-29. Identifiers (BLE address, peripheral UUID, MAC property) are removed. This file proposes SPEC changes; SPEC.md is not edited until approved.

Test rig: hub with ports A and B holding motors, port C a colour/distance sensor, port D an external motor. Fresh batteries. Hub firmware property `17 00 00 20`, protocol version property `00 03`, system type `0x40`.

## Connection (Homey BLE API)

- `homey.ble.discover([uuid128])` throws `Invalid uuid - Expected a string with 4 or 8 characters`. Scan unfiltered and match `serviceUuids` (dash-less lowercase) in code.
- The hub advertises with service `000016231212efde1623785feabcd123`; the characteristic is `000016241212efde1623785feabcd123`. `peripheral.discoverServices([])` returns the LWP service plus Generic Access and Generic Attribute.
- `adv.connect()` took about 5 s when the hub was freshly powered on and in range. A stale advertisement (hub already off) hangs about 30 s and fails with `Could not connect to peripheral`.
- The hub switches itself off about 30 s after power-on if nothing connects, and after idle. While connected and exchanging messages it stayed on for the whole 3-minute run.
- On `subscribeToNotifications`, the hub immediately sends one Hub Attached I/O message per port (no request needed).

## Ports and IO types (SPEC §3.5 / §17 need changing)

| Port ID | Meaning | IO type |
|---|---|---|
| 0x00 (A) | external port, motor with tacho here | 0x27 (internal-motor-with-tacho type, as attached to A) |
| 0x01 (B) | external port, motor with tacho here | 0x27 |
| 0x02 (C) | external port, colour/distance sensor here | 0x25 (vision sensor) |
| 0x03 (D) | external port, motor here | 0x26 (external motor with tacho) |
| 0x10 | virtual port A+B (attach event 0x02, payload `0x00 0x01` = ports A, B) | 0x27 |
| **0x32** | **RGB LED** | 0x17 |
| **0x3A** | **internal tilt sensor** | 0x28 |
| 0x3B | current sensor | 0x15 |
| 0x3C | voltage sensor | 0x14 |
| 0x46 | internal, 3 modes TRIGGER / CANVAS / VAR, no input or output modes | 0x42 |

SPEC and `constants.ts` currently say tilt = 0x32 (50) and LED = 0x63 / 99. Hardware shows **LED = 0x32, tilt = 0x3A (58)**. The attached IO type on A and B depends on what is plugged in, so port-to-capability mapping must come from the IO type, not the port.

Hub Attached I/O layout confirmed: `[len, 0, 0x04, port, event, ioType(2 LE), hwRev(4), swRev(4)]`; virtual attach is shorter: `[len, 0, 0x04, port, 0x02, ioType(2), portA, portB]`.

## Hub properties (request update `0x05`, answered with operation `0x06`)

| Property | ID | Observed |
|---|---|---|
| Advertising name | 0x01 | ASCII, default `LEGO Move Hub` |
| Button | 0x02 | `00` (released) |
| FW version | 0x03 | 4 bytes LE |
| HW version | 0x04 | 4 bytes |
| RSSI | 0x05 | `00` |
| **Battery voltage** | **0x06** | `0x64` = **100, a percentage** with fresh batteries |
| Battery type | 0x07 | `00` (normal) |
| Manufacturer | 0x08 | ASCII `LEGO System A/S` |
| Radio FW | 0x09 | ASCII |
| LWP version | 0x0A | `00 03` |
| System type | 0x0B | `0x40` |
| HW network ID | 0x0C | `0xFE` |
| Primary MAC | 0x0D | 6 bytes (identifier, not recorded) |

So `device.ts` must not scale property 0x06 by 8000: the value is already 0–100. Battery voltage in mV is available from port 0x3C.

Hub Alerts (`0x03`): operation `0x05` is rejected (`05 00 05 03 05`, Generic Error code 0x05). Operations are 1 enable, 2 disable, 3 request update. `[05 00 03 <alert> 03]` is answered with `[06 00 03 <alert> 04 <status>]` (status 0 = no alert) for alert types 1–4; enable (`op 1`) is not acknowledged.

## Port modes (response `0x43` info type 1, then `0x44` mode info)

Format: `[len, 0, 0x43, port, 0x01, caps, modeCount, inputMask(2), outputMask(2)]`.

| Port | Modes (index: name, unit) | Input mask | Output mask |
|---|---|---|---|
| A, B (motor) | 0 POWER pct, 1 SPEED pct, 2 POS deg | 0x06 (modes 1, 2) | 0x07 |
| C (vision) | 0 COLOR idx, 1 PROX, 2 COUNT, 3 REFLT pct, 4 AMBI pct, 5 COL O, 6 RGB I raw, 7 IR Tx, 8 SPEC 1, 9 DEBUG, 10 CALIB | 0x065F | 0x00A0 (modes 5, 7) |
| D (motor) | 0 POWER, 1 SPEED, 2 POS, 3 TEST | 0x06 | 0x01 |
| 0x32 LED | 0 COL O (colour index), 1 RGB O | none | 0x03 |
| 0x3A tilt | 0 ANGLE deg, 1 TILT dir, 2 ORINT dir, 3 IMPCT, 4 ACCEL, 5 OR_CF, 6 IM_CF, 7 CALIB | 0xFF | none |
| 0x3B current | 0 CUR L mA, 1 CUR S mA | 0x03 | none |
| 0x3C voltage | 0 VLT L mV, 1 VLT S mV | 0x03 | none |

Value format (`0x44`, info type 0x80: `[datasets, type(0=8bit,1=16bit,2=32bit,3=float), figures, decimals]`): motor POS is one 32-bit value; colour RGB (mode 6) is three 16-bit values; tilt ANGLE is two 8-bit values and ACCEL three 8-bit values; current and voltage are one 16-bit value.

## Input format and values

- `Port Input Format Setup` (`0x41`, `[port, mode, delta(4 LE)=1, notify=1]`) is acknowledged with `0x47` `[port, mode, delta(4), notify]`. Disabling (`notify=0`) is acknowledged the same way.
- Values arrive as `0x45` `[port, ...little-endian dataset bytes]`. Examples: current (mode 1) `8b 00` / `8c 00`; voltage (mode 0) `2f 0c` (0x0C2F); colour reflection (mode 3) single byte `09`–`0b`; tilt accel (mode 4) `02 00 42`; vision RGB `25 00 24 00 23 00`.
- Tilt encoding: see "Interactive run" below.

## Actuators

- Every `0x81` command with startup/completion `0x11` (execute immediately, feedback) produced `0x82` feedback `[port, 0x0a]` (command complete, buffer empty).
- LED: `81 32 11 51 00 <colourIndex>` (mode 0) and `81 32 11 51 01 <r> <g> <b>` (mode 1) after setting the matching input format with notify off. All were accepted and displayed (see "Interactive run").
- Motor `startSpeed`: `81 <port> 11 07 <speed int8> <maxPower> 03` and stop (`speed 0`) accepted on ports A, B, D and the virtual port 0x10 with `0x0a` feedback; all turned (see "Interactive run").

## Interactive run (terminal console, 2026-11-29)

All steps completed with the user answering on screen. Raw data stays in `probe-output/`.

### Button (hub property 0x02, updates enabled with op 0x02)

One press and release produced `01` (pressed), `02`, then `00` (released). The meaning of `02` is not identified (possibly "held"); treat `01` as the press edge.

### Tilt sensor, port 0x3A

Hub positions were described from the user's point of view with the front of the hub as the nose.

| Position | ACCEL (mode 4, three signed bytes x y z) | ANGLE (mode 0, two signed bytes) | TILT (mode 1) | ORIENT (mode 2) |
|---|---|---|---|---|
| Flat, label up | `02 fd 42` = 2, -3, +66 | 0, -1 | 0 | 0 |
| Nose up | `00 d5 30` = 0, -43, +48 | 0, -41 | 9 | 1 |
| Nose down | `ff 2d 2e` = -1, +45, +46 | 0/1, +45 | 3 | 2 |
| Left side | `c4 03 15` = -60, +3, +21 | +74, +2 | 7 | 4 |
| Right side | `3c 00 19` = +60, 0, +25 | -70, 0 | 5 | 3 |
| Upside down | `02 04 bf` = 2, +4, -65 | -90, -2 | 0 | 5 |

- ACCEL is the useful mode for `measure_tilt_x/y/z`: x grows towards the right side, y grows when the nose goes down, z is about +64 flat and about -64 upside down (raw units, roughly 64 = 1 g).
- ANGLE saturates at ±90°, so flat and upside down are only separable by ACCEL z or ORIENT.
- TILT direction codes seen: 0 neutral, 9 nose up, 3 nose down, 7 left, 5 right. ORIENT codes seen: 0 flat, 1 nose up, 2 nose down, 3 right, 4 left, 5 upside down.

### LED (port 0x32)

Colour index mode (mode 0): index 0 off, 3 blue, 5 green (cyan-ish), 6 green, 7 yellow, 8 orange, 9 red, 10 white (all as seen by the user). RGB mode (mode 1): (255,0,0) red, (0,255,0) green, (0,0,255) blue, (255,255,255) white, (255,128,0) looked yellow, so the LED response is not linear and mid values shift towards yellow.

### Motors

| Port | +30 (`startSpeed`) direction | -30 |
|---|---|---|
| A (0x00) | counter-clockwise, looking at the shaft | opposite |
| B (0x01) | clockwise | opposite |
| D (0x03, external) | clockwise | opposite |
| 0x10 (virtual A+B) | drives both A and B | reverse of the above |

- A and B are mounted on opposite sides of the hub, so the same command turns them in opposite directions. The virtual port 0x10 therefore drives both at the same speed in opposite shaft directions: with wheels fitted, `+speed` drives the hub straight in one direction and `-speed` reverses. A per-motor driver (turning on the spot) must send different signs to A and B, or use the dual-motor command on 0x10 for straight driving. The sign convention for "forward" needs to be chosen and recorded in SPEC.
- Position readback (mode 2): the early probe toggled the mode on and off around each reading and saw nothing after motion. The rig test below shows that was the wrong way to read it; see *Motor position (rig test)*.

### Motor position (rig test, 2026-11-29)

Rig: external motor (IO 0x26) on port D turns a four-colour pinwheel in front of the colour sensor on port C. Probe step `stepRig`.

- **Streaming works.** Mode 2 (POS) with delta 1 and notifications on sends a 4-byte signed little-endian value about every 45 ms while the motor turns. Unit: degrees. Mode 1 (SPEED) streams a one-byte value the same way.
- **Re-enabling the mode does not reliably send a value.** Enabling mode 2 after a move returned a value in one run and nothing in another. Do not use mode toggling to read a position.
- **On-demand read works.** `0x21 <port> 0x00` (port information request, type 0) is answered every time with a `0x45` port value for the current mode, even with notifications off.
- **Accuracy.** `StartSpeedForDegrees` (0x0b) with speed 30 and end state brake: 90 gave 91, a second 90 gave 180, 180 gave 360, 360 gave 720 (streamed 724, settled to 720), and -90 gave 630 (streamed 626). `GotoAbsolutePosition` (0x0d) landed on 0, 90, 180, 270, 360 and back to 0 (streamed -4, settled to 0). The streamed value can be a few degrees off while the motor settles; the requested value after settling is exact.
- **Zeroing.** `WriteDirectModeData` (0x51) with mode 2 and a 32-bit value presets the encoder without moving the motor. The first reading after power-on can be `ff ff ff ff` on motors that have not been zeroed.
- **Colour check.** In the absolute series the sensor showed one distinct colour per 90 degrees, the same colour at 0 and 360, and the same colour at 360 and 720 in the relative series. This confirms the reported angle matches the physical angle at a 1:1 shaft ratio.
- **Built-in motor on port A (IO 0x27), same rig moved to A.** Streaming and the 0x21 value request behave as on the external motor, and the streamed and requested values agree. Accuracy is a little worse: relative 90, 90, 180, 360, -90 read 92, 182, 362, 722 and 628; absolute 0, 90, 180, 270, 360, 0 read 0, 92, 182, 272, 362 and -2. That is a steady offset of about +2 degrees after the first move, with the last relative move 4 degrees short. The colour sensor read 255 (no reading) at every stop because the pinwheel came to rest at roughly 45 degrees to the sensor, so there is no independent physical check for motor A; the operator saw clean, repeatable motion.
- **Mode 3** on this motor returns erratic 10-byte values and is not an absolute position. Not used.
- **Notification duplicates.** The Homey BLE callback delivered each received message 2 to 3 times in the probe. The driver must tolerate duplicate notifications.
- **Colour at rest.** The sensor only sends on change, so a stationary pinwheel gives no new samples; read the last streamed value or request it.
- Two runs dropped the BLE link early, one 6 s after connecting, before any command. Cause unknown.

### Vision sensor (port 0x02, IO 0x25)

- Colour mode 0 returned index 9 for red, 3 for blue, 7 for yellow, 10 for white, 0xFF with nothing in front. Green read 0 (no colour), possibly the test object; not confirmed.
- Proximity mode 1 reads 0–2 with an object about 2 cm away and 10 with nothing in front (smaller = closer).

### Battery

Hub property 0x06 read 100 with fresh cells. Voltage sensor (port 0x3C mode 0) read `34 0c` (3124 raw) and current (0x3B mode 0) `8b 00` (139 raw); raw units need the mode's SI range (info type 3) to convert and were not decoded.

## Proposed follow-ups

- Change SPEC §3.5 and §17 port map and tilt/LED IDs; fix `PORT_MAP`, `IoTypeMap` and tests (issue #4).
- Treat hub property 0x06 as a percentage; keep `measure_battery` as that value (issue #5).
- Alerts: use operations 1/3 as above; update SPEC §3 accordingly.
- Add SPEC text for the tilt ACCEL axes, button values (01 press), and the motor/virtual-port direction convention.
- Use position streaming or the 0x21 value request, not mode toggling, for motor position (issue #17, SPEC change proposed).
- Add parser/controller tests from the byte examples above.
