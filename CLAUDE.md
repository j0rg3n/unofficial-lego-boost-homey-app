# CLAUDE.md — Development Rules

Standing instructions for this codebase. Read before making changes.
Procedures and reference material live in project skills under `.claude/skills/`; this file keeps only the rules that always apply.

## Layout

- `SPEC.md` — source of truth for protocol, interfaces, data shapes, capability mappings.
- `com.fabeljet.unofficial-lego-boost-driver/` — the Homey app (TypeScript). Run `npm test`, `npm run coverage`, `npm run lint` from here.
- Work is tracked in GitHub issues, not in a TODO file.

## Skills

| Skill | Use it for |
|---|---|
| `dev-workflow` | The per-change procedure and issue conventions |
| `writing-tests` | Coverage targets, mocks, naming, test style, Playwright |
| `homey-sdk-gotchas` | Non-obvious Homey SDK v3 / BLE API behaviour |
| `no-real-data` | Keeping real names, places and device identifiers out of the repo |
| `hardware-probe` | Mapping LEGO Boost commands against a real hub |

## No real data

This repo is public. No real names, places, emails, device identifiers (BLE UUIDs, MACs, hub names), network details or credentials in test data, docs, source, logs, commits or issues. Use the placeholders in the `no-real-data` skill. Apply it to every file you write.

## Architecture rules

- **TypeScript only.** All source files are `.ts`; no `.js` files.
- **No Homey SDK imports in `lib/`.** `require('homey')` / `import 'homey'` belongs in `app.ts` and `drivers/` only.
- **No BLE primitives in `lib/` except `LWPClient.ts`.** `BoostController` and below must work with `MockLWPClient` unchanged.
- **No test mocks in production code.** `lib/`, `drivers/` and `app.ts` never import from `test/`.
- **`device.ts` stays thin.** Business logic goes in `BoostController`.
- **`constants.ts` is the single source of truth** for UUIDs, message type bytes and IO type IDs. No magic numbers elsewhere except tests.

## Testing rules

- Coverage: overall > 65%, pure logic modules (`MessageParser`, `MessageBuilder`, `IoTypeMap`, `PortStateManager`) > 80%.
- Every change ships with tests. Tests never need a real BLE device or a running Homey.
- Details: `writing-tests` skill.

## Work tracking

- Every change maps to a GitHub issue; reference it in the commit. Details and issue conventions: `dev-workflow` skill.
- Issues stay short and link SPEC sections rather than repeating them.

## SPEC.md rules

- SPEC.md is the source of truth. **Ask the user before changing it.** If implementation shows the SPEC is wrong or incomplete, propose the change and wait for approval.
- Do not silently deviate from the SPEC. If a decision proves impractical, update the SPEC with the reason once approved.

## Hardware

- The Boost hub is connected to the Homey over BLE, and the hub auto-powers-off quickly. Whenever hardware contact is needed, ask the user to power it on first. Details: `hardware-probe` skill.
