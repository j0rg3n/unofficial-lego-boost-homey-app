---
name: writing-tests
description: Testing conventions for this repo - coverage targets, mocks (MockLWPClient, MockHomeyDevice), file naming, test style, Playwright for pairing UI. Use when adding or changing tests, creating a mock, or deciding how to test a module.
---

# Writing tests

## Coverage

- Overall target: **> 65%**.
- Pure logic modules (`MessageParser`, `MessageBuilder`, `IoTypeMap`, `PortStateManager`): **> 80%**.
- Do not close a group's issues if its coverage target is not met.
- Run `npm run coverage` before considering a group done.

## Every step must be testable

- Each issue produces at least one test file, or adds tests to an existing one.
- If a module cannot be tested without a real BLE device or a real Homey, the structure is wrong. Fix the architecture first.

## Mocking

- **BLE layer**: use `MockLWPClient` (SPEC §15). Never write a test that needs a real BLE peripheral.
- **Homey SDK**: use `MockHomeyDevice`. Never write a test that needs a running Homey.
- **Keep mocks honest**: a mock implements the same interface as the real class. When the real interface changes, update the mock in the same change.
- **Mock state is test state**: assert on outgoing BLE messages with `mock.getLastSentMessage()` / `mock.getSentMessages()`. Do not inspect internal controller state.
- Mocks must not be imported from production code (`lib/`, `drivers/`, `app.ts`).

## Pairing UI

- HTML pairing views are tested with **Playwright** (`test/e2e/`), headless in CI.
- Cover at least: device found and selected, empty scan result, connection error display.
- Use unit tests, not Playwright, for non-UI logic.

## Naming

- Unit tests: `test/<ModuleName>.test.ts`
- E2E tests: `test/e2e/<feature>.spec.ts`
- Mocks: `test/mocks/<MockName>.ts`

## Style

- Protocol tests assert explicit bytes: `expect(msg[2]).toBe(0x41)`, not snapshots.
- Test names describe behaviour: `'emits port_detached and nulls capability values when IO detaches'`.
- Group tests with `describe` blocks named after the method or behaviour under test.
- Fixtures captured from real hardware are kept as raw hex strings with a comment naming the command that produced them. Strip anything that identifies the device or its owner (see the `no-real-data` skill).
