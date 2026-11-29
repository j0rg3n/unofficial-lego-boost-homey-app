---
name: homey-sdk-gotchas
description: Non-obvious Homey SDK v3 and BLE API behaviour (onSettings signature, BLE UUID formats, service discovery calls, flow card file layout, publish image and battery requirements). Use when writing or debugging driver.ts, device.ts, app.ts, compose JSON files, flow cards, or BLE code.
---

# Homey SDK gotchas

Quick reference. Full context is in SPEC §19–21.

## BLE

- **UUID formats**: without dashes for shorthand read/write (`peripheral.read(svcUuid, charUuid)`), with dashes for `discoverCharacteristics([uuid])`.
- **Service discovery**: `peripheral.discoverServices([])` takes an empty array, not no argument. `service.discoverCharacteristics([uuid])` is plural and takes an array.
- **Notifications**: `subscribeToNotifications(callback)`, not `enableNotify()`.
- **Peripheral identity**: store `advertisement.uuid` in the device store, not the numeric scan ID from `ble.discover()`. Reconnect with `ble.find(peripheralUuid)`.
- **Manifest permission**: the app needs `homey:wireless:ble` in `permissions`.

## Devices and settings

- **`onSettings`**: SDK v3 passes one destructured object: `async onSettings({ oldSettings, newSettings, changedKeys })`. The two-argument form silently assigns the whole object to `oldSettings`.
- **Setting input type**: `"text"`, not `"string"`.
- **Dropdown values**: inline in `driver.compose.json`, not in app-level driver settings.
- **Custom capabilities**: define in `.homeycompose/capabilities/<capabilityId>.json` and reference from `driver.compose.json`.
- **Capability listeners**: every settable capability needs `registerCapabilityListener`, or Homey logs `Missing Capability Listener`.
- **LED hue + saturation**: Homey fires separate events within milliseconds. Debounce 200 ms so both coalesce into one BLE write (SPEC §19).

## Flow cards

- **Files**: one JSON file per card under `.homeycompose/flow/triggers|conditions|actions/`. Never put a `flows` (plural) key in `app.json`; SDK v3 expects `flow` (singular) assembled from those files.
- **Tokens**: use the `name` field, not `id`.
- **Triggers**: `getDeviceTriggerCard()` for device-scoped triggers, `getTriggerCard()` for app-level ones.

## Pairing

- `pair: [{ id: "list" }]` requires `drivers/boost/pair/list.html` to exist, even if empty.

## Publishing

- **Driver images**: `small.png` (75 × 75) and `large.png` (500 × 500) under `drivers/boost/assets/images/`.
- **Battery**: `measure_battery` requires an `energy.batteries` entry in the driver manifest.
