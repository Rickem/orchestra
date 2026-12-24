# Shared lessons

Lessons move from a project into the factory only by hand, after review. Nothing is captured or promoted automatically.

## Process

1. **Capture.** At handover, or after a review, test failure or incident, write a candidate using `templates/governance/LESSON.md`. Keep it in the project.
2. **Sanitise.** Remove secrets, credentials, personal data, client names and anything about the project's business logic, data or architecture. Tick the checklist in the template.
3. **Classify.** `project-only` lessons stay in that project's docs. Only a rule that would help an unrelated project is `reusable`.
4. **Review.** The factory owner reads each reusable candidate and approves or rejects it.
5. **Promote.** Apply an approved lesson as a small edit to a standard, skill or agent in this repository. Add a row below and a `CHANGELOG.md` entry.
6. **Retire.** If a lesson proves wrong or outdated, revert the edit and mark the row retired with the reason.

## Register

| ID | Date | Lesson | Applied in | Factory version | Status |
|---|---|---|---|---|---|
| L-001 | 2026-11-21 | A test command must be run once before it is recorded as a gate; a wrong command can look like a failing test. | `skills/init/SKILL.md` step 4 (confirm gate commands) | 0.1.0 | approved |
| L-002 | 2026-11-21 | A plugin change must carry a new version before it is installed; the installed copy is a cached snapshot that is not refreshed while the version number is unchanged, so it can drift from the source. | `docs/governance/MAINTENANCE.md` (routine table: bump versions together) | 0.1.2 | approved |
| L-003 | 2026-11-21 | A safety hook that returns "ask" must be tested in each permission mode; a prompt that never appears is no control. | `hooks/scripts/guard.mjs`, `hooks/README.md` | 0.1.2 | approved |
| L-004 | 2026-12-03 | A background agent that hits a permission prompt waits until someone looks, up to 10 hours. Pre-approve gate commands and change files through Edit/Write. | `agents/implementer.md`, `agents/acceptance-verifier.md`, `scripts/doctor.mjs`, `skills/init/SKILL.md` | 0.3.0 | approved |
| L-005 | 2026-12-03 | Agents ran the full suite after nearly every edit (22–30 check commands per task). Focused tests while working, each gate once at the end. | `agents/implementer.md`, `skills/feature-implementation/SKILL.md` | 0.3.0 | approved |
| L-006 | 2026-12-03 | A length limit nobody enforces is not met; the main session's replies were governed by no orchestra rule. One report shape, in the `CLAUDE.md` block too. | `standards/concise-output.md`, `templates/project/CLAUDE.block.md` | 0.3.0 | approved |
| L-007 | 2026-12-12 | Measuring only agents missed the largest cost: the main session waiting on the user and on prompts. Measure the whole session before tuning agents. | `scripts/metrics.mjs`, `skills/metrics/SKILL.md` | 0.4.0 | approved |
| L-008 | 2026-12-12 | A review with no stop rule loops: fixing Lows invites a re-review that finds new Lows. One fix round, one re-review of the fix diff. | `skills/code-review/SKILL.md`, `standards/severity.md` | 0.4.0 | approved |
| L-009 | 2026-12-24 | A "fix without asking" rule that covers only the first review still stops the work: findings from the design review and re-reviews waited on the user, who always said fix. State the rule for every review, once. | `skills/code-review/SKILL.md`, `skills/ui-design/SKILL.md`, `standards/severity.md` | 0.6.0 | approved |
| L-010 | 2026-12-24 | A gate that takes half an hour, rerun by the implementer, each fix round and the verifier, costs more than the code. Run affected tests while working and the full suite once, on the final code. | `standards/quality-gates.md` | 0.6.0 | approved |
| L-011 | 2026-12-24 | Ask for approval of a plan, not of each step inside it: commit and start-next questions got a yes every time. | `skills/feature-implementation/SKILL.md`, `templates/project/CLAUDE.block.md` | 0.6.0 | approved |

L-001 came from building the sample project: `node --test test/` fails on Node 22 for a reason unrelated to the code.
