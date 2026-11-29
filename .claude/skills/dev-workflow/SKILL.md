---
name: dev-workflow
description: Step-by-step procedure for making a change in this repo (pick a GitHub issue, implement, test, smoke test, compare to SPEC, commit, document learnings). Use at the start of any implementation task, before committing, or when asked "how do I work on this".
---

# Dev workflow

For every change, follow these steps in order.

1. **Pick the issue.** Work is tracked in GitHub issues (`gh issue list`). Read the issue and the SPEC sections it references. If the work has no issue, create one first (see "Issues" below).
2. **Keep the change set small.** One issue per commit where possible. Reference the issue in the commit message (`Refs #12` or `Fixes #12`).
3. **Run tests and coverage.** `npm test && npm run coverage` from the app directory (`com.fabeljet.unofficial-lego-boost-driver/`). For UI changes, also validate manually: write down the steps and stop until the user confirms. See the `writing-tests` skill.
4. **Smoke test.** `timeout 10 homey app run --remote | ts` (the `ts` timestamps make log ordering clear). Changes that touch BLE behaviour need a hardware check; see the `hardware-probe` skill.
5. **Compare against SPEC.** Check the implementation against the relevant SPEC section before committing.
6. **Commit.** Once per completed issue or sub-task.
7. **Document learnings.** Technical discoveries about Homey or BLE go in SPEC.md §Implementation Notes. Product insights go in SPEC.md. Confirmed hardware behaviour is proposed as a SPEC update (see `hardware-probe`). Ask the user before editing SPEC.md.

Apply the `no-real-data` skill to everything you write in steps 3–7.

## Issues

- One issue per deliverable, with a one-sentence "what to build" and a "how to test" line.
- Do not copy protocol details, data shapes, or signatures into an issue. Link the SPEC section (`SPEC §4`) instead. If an issue needs to explain what a method does, SPEC is incomplete: propose a SPEC update.
- Issues carry a `group:N` label that gives the build order. Groups are completed in order; issues within a group are independent and can be done in parallel. Do not add hidden dependencies between issues in a group.
- Work found during implementation becomes a new issue. Do not widen a finished issue.
- Bugs get the `bug` label. Documentation work gets `documentation`. Features that are implemented but not verified on a real device get the `needs-hardware-verification` label.
- Close an issue only when its test criterion is met. Do not delete issues.
