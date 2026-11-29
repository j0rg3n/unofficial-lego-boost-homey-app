---
name: hardware-probe
description: Procedure for running the BLE probe against a real LEGO Boost Move Hub through a Homey (command mapping, port/IO discovery, sensor and actuator checks). Use when verifying protocol behaviour on hardware, debugging BLE issues that mocks cannot show, or recording confirmed hardware findings.
---

# Hardware probe

The hub is paired to a Homey over BLE, so all hardware contact goes through the Homey app running with `homey app run --remote`.

## Hub constraints

- The hub **auto-powers-off aggressively** when idle. Ask the user to power it on (press the green button) before every run, and tell them when the probe starts waiting. The probe scans for up to `PROBE_SCAN_TIMEOUT_MS` (3 min), so start it first and ask for power-on right after.
- Only one BLE central can be connected. If the hub is connected to something else, the scan finds nothing.
- Actuator phase turns motors and changes the LED. Ask before enabling it with anything attached that could be damaged or move.
- Never send Hub Action 0x02 `switch off` while you need the session.

## Code

- `tools/probe-console.mts`: terminal app, run by the user. It sets `PROBE_ENABLED`, starts `homey app run --remote`, shows instructions and numbered answer choices, and saves `probe-output/results-<time>.json` plus the raw run log. Restores `probe/config.ts` on exit.
- `probe/Probe.ts`: runs on the Homey. Connects to the hub, keeps it awake with a request every 8 s while waiting for answers, and walks through the steps: hub properties, battery, button, alerts, tilt in six positions, LED colour index and RGB (user says what colour they see), motors (direction, position before/after), vision sensor colours. Logs every byte as `[PROBE] TX/RX`.
- `probe/ProbeServer.ts`: dev-only HTTP channel (port 8765, random token printed in the log) between the probe and the console. Runs only during a probe run.
- `probe/config.ts`: `PROBE_ENABLED` (keep `false` in commits), scan timeout, port.
- The manifest needs the `homey:wireless:ble` permission.

## Running

1. User: `homey login` and `homey select` once.
2. User runs, from the app directory, in their own terminal: `npm run probe` (or `! npm run probe` in this session is not possible: it needs keyboard input).
3. Follow the on-screen prompts. The console says when to press the hub button.
4. To add a check, add a step to `Probe.ts` that uses `listen()`, `tx()`, `ask()` and `record()`.

Claude cannot answer the prompts. Ask the user to run it, then read `probe-output/results-*.json`.

## Recording results

- Raw logs stay in `probe-output/` (git-ignored). They contain device identifiers.
- Apply the `no-real-data` skill before anything leaves that directory.
- Summarise confirmed behaviour as a proposed SPEC change (ask the user before editing SPEC.md). Include the scrubbed TX/RX bytes and the command that produced them.
- Mismatches between SPEC and hardware become GitHub issues with the `bug` label.
- Turn confirmed byte captures into parser/builder unit-test fixtures.
