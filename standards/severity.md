# Finding severity

| Level | Meaning | Effect on gates |
|---|---|---|
| Critical | Immediate severe security, data-integrity or system-compromise risk | Blocks. Escalate to the user at once. |
| High | Major functional failure, privilege issue or serious regression | Blocks until fixed or explicitly accepted by the user. |
| Medium | Material defect or maintainability risk with limited impact | Fix or log as a task before release. |
| Low | Minor defect or improvement | Log; fix only if the user asks. |
| Informational | Observation or optional recommendation | No action required. |

Rules:

- Mark each finding **confirmed** (reproduced or proven from code) or **potential** (plausible, not proven).
- Every defect finding names a concrete case: the input or situation that leads to the wrong result. No case, no finding. Code-smell judgement calls (`code-smells.md`) name the hunk instead and are always potential.
- Before reporting code as unused, search the whole repository for it, including tests, fixtures, config and string or dynamic references.
- Judge scale against the load the project expects (README, deploy config: one user running a script, or many users and processes at once), and state the load assumed.
- A `shortcut:` comment that names its limit (see `concise-output.md`) is a recorded decision, not a finding, unless the expected load already crosses that limit.
- One fix round per review, then one re-review of the fix diff only; a new Critical or High is the only reason for another round (`/orchestra:code-review`).
- A review states its scope and limits. A limited review is never called a complete audit.
- Findings go in `docs/quality/REVIEW_LOG.md` using the one-line format in `concise-output.md`.
- Design findings use the same levels, mapped in `${CLAUDE_PLUGIN_ROOT}/skills/ui-design/references/review.md`. A taste finding is Medium at most unless it contradicts the approved design.

The case, unused-code, load and shortcut rules adapt ponytail 5.3.3 (MIT, github.com/DietrichGebert/ponytail).
