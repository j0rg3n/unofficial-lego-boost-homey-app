---
name: no-real-data
description: Rule that no real personal or environment data (real names, places, addresses, emails, device identifiers, network names, tokens) may appear in test data, fixtures, documentation, source code, logs, commits or GitHub issues. Use whenever writing or editing tests, fixtures, docs, comments, sample logs, issue text or commit messages, and before committing hardware captures.
---

# No real data

This repository is public. Nothing in it may identify a real person, place or device.

## Applies to

Source code, comments, test data and fixtures, documentation (README, SPEC, CLAUDE.md, skills), captured logs and hex dumps, commit messages, and GitHub issue and PR text.

## What counts as real data

- Names of people, including the owner and their family or colleagues.
- Places: home or room names, street addresses, cities, GPS coordinates, Wi-Fi/SSID names.
- Contact details: email addresses, phone numbers, usernames, hostnames, IP and MAC addresses.
- Device identifiers from real hardware: BLE peripheral UUIDs, MAC addresses, serial numbers, Homey IDs and cloud IDs, and user-assigned device names (the hub's advertised name can be edited by its owner).
- Credentials of any kind: tokens, API keys, `env.json` contents.
- Employer or company names where they point at a person.

## What to use instead

Use obviously fictional placeholders, and keep them stable so tests stay readable:

| Kind | Placeholder |
|---|---|
| Person | `Alex Example` |
| Place / room | `Example Room`, `Test Lab` |
| Email | `alex@example.com` (reserved domain) |
| BLE UUID | `00000000-0000-4000-8000-000000000001` |
| MAC address | `AA:BB:CC:DD:EE:01` |
| Hub name | `Test Hub` |
| Homey / device ID | `test-device-1` |
| IP | `192.0.2.10` (reserved documentation range) |

Protocol constants are not real data. The LEGO service and characteristic UUIDs, message type bytes and IO type IDs are public protocol facts and belong in `constants.ts` and the SPEC.

## Hardware captures

Captured logs and hex dumps are valuable, but scrub them before they leave your machine:

1. Replace peripheral UUIDs, MAC addresses and advertised names with the placeholders above.
2. Keep the byte payloads. Check that no payload embeds a name or address (for example a hub-name property response or a firmware string with a serial number).
3. Raw captures stay in the local, git-ignored `probe-output/` directory. Only the scrubbed result goes into SPEC, a fixture or an issue.
4. Re-read the final text once more for anything you missed.

## Allowed exceptions

- Third-party public references (links to upstream projects and documentation).
- The author and license attribution that the Homey manifest and LICENSE require. Keep this to what the manifest needs, and let the repo owner decide its content.

## Before committing

Search the diff for: the owner's name or handle, email addresses, `@`, MAC-like patterns (`[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}`), UUIDs that are not the LEGO ones, IP addresses, and the words "home", "kitchen", "office". If there is a hit, replace it or confirm it is a listed exception.

If real data was already committed or pushed, tell the user. Removing it from the working tree does not remove it from git history.
