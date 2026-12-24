# Quality gates and task status

## Gates

Gates are configured per project in `.orchestra/project.json` under `gates`. Each gate has a `command` (or `"manual"`), and `required: true|false`. Orchestra never assumes a command; `init` detects candidates and the user confirms them.

| Gate | Typical source | Default |
|---|---|---|
| `test` | Project test command | required |
| `lint` | Project linter | required if one exists |
| `typecheck` | Compiler or type checker | required if one exists |
| `build` | Build command | required if one exists |
| `codeReview` | `/orchestra:code-review` | required |
| `securityReview` | `/orchestra:security-review` | required for sensitive changes (see `lifecycle.md`) |
| `acceptance` | `acceptance-verifier` agent | required for standard and full tiers |

Design review (`/orchestra:ui-design review`) is required by rule, with no key in `project.json`, for tasks that touch UI on the standard and full tiers (see `lifecycle.md`).

A required gate is never skipped silently. To waive one, the user says so and the waiver is written to the task's verification log with a reason.

## Slow gates

A gate command is slow when a full run takes more than 5 minutes. The main session then records it in `.orchestra/project.json`, so every later task knows: `"slow": ["<command>"]` on that gate. It commits that file with the task and names the slow commands when it dispatches an implementer or verifier, whose worktree may not have the entry yet. If a gate chains several commands, list only the slow ones; the others run as usual.

- **While working:** the implementer, `/orchestra:testing` and the fix rounds run only the affected tests: the changed test files and the tests of every caller the change reaches. Log `affected tests only; full run owed`.
- **Once, at the end:** the full command runs on the final code, after the last review fix: by the acceptance verifier (standard, full), or before `verified` is set (light).
- `verified` always needs that full pass. If code changes after it, it runs again.
- If it fails: fix the cause, run the affected tests, re-review the fix diff, then run it in full again. After a third failed full run, set the task `blocked` and report the cause.

## Definition of done

A task is done when every applicable item holds:

- Acceptance criteria are met and independently checked.
- The change follows the project's architecture and conventions.
- Required gates ran and passed; results are in the verification log.
- Input validation, error handling, authorization and data access were considered.
- UI changes follow `docs/design/DESIGN.md`; accessibility and responsive behaviour were checked, by `/orchestra:ui-design review` where the tier requires it.
- No open Critical or High finding; every Medium fixed, or logged as a task after two fix rounds.
- Affected documentation is updated.

## Task status

| Status | Meaning | Who moves it here |
|---|---|---|
| `not-started` | Specified, not begun | Planner |
| `in-progress` | Being implemented | Implementer |
| `blocked` | Cannot proceed; reason recorded | Anyone |
| `implemented-unverified` | Code written; gates not yet run | Implementer |
| `in-review` | Gates passed; review under way | Tester |
| `verified` | Review clean and acceptance criteria independently confirmed | Acceptance verifier (standard, full); the review step (light) |
| `accepted` | The user accepted it | User only, once per sprint at the demo |

The implementer never sets `verified` or `accepted` on their own work.

The `acceptance` gate is the acceptance verifier's independent check, which sets `verified`; it is not a stop for the user. Dependent tasks start at `verified`. The user accepts the sprint's verified tasks in one answer at the sprint demo (`/orchestra:sprint-planning`, Sprint end); never ask task by task.

Order: command gates, then the reviews together (code, security if needed, design for UI tasks) and their fix rounds, then acceptance. `verified` is never set while a required review is still pending. A test command that runs zero tests does not pass the `test` gate.

## Verification log

Each task file ends with a `## Verification log`. One line per check:

`YYYY-MM-DD | gate | ran: <command> | pass/fail | note`

`/orchestra:testing` adds `state:<hash>` from `scripts/code-state.mjs` to the note. A gate that took over 5 minutes also gets its minutes in the note. A deterministic gate (`lint`, `typecheck`, `build`) that passed on the same state need not rerun; `test` always reruns at acceptance.
