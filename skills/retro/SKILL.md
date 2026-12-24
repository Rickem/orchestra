---
name: retro
description: Use after a sprint, a slow or failed task, or a run of review findings, to find what in the agents' environment cost time or let mistakes through - approval waits, repeated checks, missing automated checks, hard-to-find code, bloated instructions - and propose fixes backed by measured evidence. Proposes only; applies nothing without approval.
---

# Retro

Read `${CLAUDE_PLUGIN_ROOT}/standards/principles.md` and `${CLAUDE_PLUGIN_ROOT}/standards/concise-output.md` first.

The aim is a better environment for the next run, not a verdict on the last one. Every proposal rests on an observed cost; "it would be better if" without evidence is not a finding.

## Inputs

- `node "${CLAUDE_PLUGIN_ROOT}/scripts/metrics.mjs" --project . --json`, optionally `--since <date>`.
- `docs/quality/REVIEW_LOG.md`, defect reports, and the verification logs of the tasks in scope.
- The session transcripts, only to inspect a specific stuck or slow run the metrics point to.

## Steps

1. **Measure.** Run the metrics. Note the three largest costs.
2. **Look for each kind of finding**, using the evidence named:

   | Finding | Evidence | Usual fix |
   |---|---|---|
   | Approval wait | `stuck` calls marked `approval wait` | Pre-approve the command in `.claude/settings.json`, or route the work through Edit/Write |
   | Repeated checks | `checks/run` well above the number of gates | Focused test command in `project.json`; slow suites (e2e) split from the per-edit loop |
   | Needless approval | `only a go-ahead` close to the number of messages from you | Check the `CLAUDE.md` block is current (doctor) and the sprint file has `Approved by` |
   | Review loop | `Fix rounds` above 2 on one task | Find which review started late or which fix broke something; run the reviews together |
   | Slow command | `stuck` calls marked `slow command` | Narrower command, a timeout, a cache |
   | Missing automated check | A review finding or defect a tool could have caught | A lint rule, hook or CI job, never a written rule; check first whether one exists but is not wired |
   | Missing guardrail | No pre-commit hook and no CI job running the gates | A CI job or hook running them |
   | Reviewer miss | A defect found after review | A rule for the reviewer: a check if mechanical, a project standard if it is a judgement call |
   | Navigation | Many tool calls before the first edit; repeated reads of the same files | A pointer in `CLAUDE.md` or the task file to where that code lives |
   | Instruction bloat | Lines in `CLAUDE.md` or project docs that change no behaviour | Delete them |
   | Long reports | `report lines p90` over 8, or reply words p90 over 120 | Point the agent at the report shape; check the `CLAUDE.md` block is current (doctor) |

3. **Rank.** Order by minutes lost or defects let through, most first. Drop anything you cannot tie to a number or a specific finding.
4. **Propose.** One line each: finding, evidence, fix, where it applies (`project` or `factory`), and the metric that should move.
5. **Apply on approval only.** A project fix is a normal small change. A factory fix follows `${CLAUDE_PLUGIN_ROOT}/docs/governance/LESSONS.md`: sanitised, reviewed, then promoted.
6. **Close the loop.** After the next runs, rerun the metrics with `--since` the change date and report whether the named metric moved. Revert a fix that did not help.

## Output

🟡 per proposal, most costly first, then `Not checked`. Evidence stays as numbers and paths; no transcript excerpts.

Adapted from Matt Pocock's `retro` skill (MIT, github.com/mattpocock/skills).
