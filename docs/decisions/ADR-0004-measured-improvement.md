# ADR-0004: Measure runs, and absorb proven practices instead of adding upstreams

Date: 2026-12-03
Status: accepted
Approved by: project owner

## Context

Agents were slow and reports long, but nothing measured either. Transcripts of three projects (see `docs/governance/METRICS_BASELINE.md`) showed the time went to commands waiting on permission prompts nobody saw and to the full suite running 22–30 times per task, not to model speed. Report limits were stated but not met.

Matt Pocock's skills (MIT, github.com/mattpocock/skills) hold practices orchestra lacked: a spec axis in review, test-quality rules, a code-smell baseline, a retro that turns mistakes into automated checks, and "a run never waits for a human". Installing them as an upstream would give two owners for code review and TDD, require his setup skill and an issue tracker, and track a fast-moving repository.

## Decision

- Add `scripts/metrics.mjs` and `/orchestra:metrics`. A factory change cites a metric it should move, and is checked against it after real runs.
- Add `/orchestra:retro`, which turns measured costs and review misses into proposals: pre-approved commands, automated checks over written rules, pointers over exploration. It applies nothing without approval.
- Absorb the practices, paraphrased and credited, into orchestra's own files: `standards/test-quality.md`, `standards/code-smells.md`, the spec axis of `/orchestra:code-review` (new `spec-reviewer` agent), the retro, and the no-waiting command rules of the implementer and verifier. Matt Pocock's repository is not an upstream and is not in the manifest.
- Add `scripts/code-state.mjs` so deterministic gates are not rerun on unchanged code. Tests always rerun at acceptance.
- Reports take one shape (🔴 Urgent, 🟡 Needs you, 🟢 Done, Not checked) in every agent, skill and the project `CLAUDE.md` block, which governs the main session's replies.
- Agents keep the session's model. Speed comes from removing waits and repeated work, never from a weaker model or fewer checks.

The agent count goes from three to four, an exception to ADR-0002: the spec check needs a fresh context with read-only tools, and no upstream agent reviews against acceptance criteria.

## Alternatives considered

| Option | Why not |
|---|---|
| Install mattpocock/skills as an upstream | Second owner for review and TDD; needs his setup and an issue tracker; frequent changes |
| A faster model for agents | Lowers quality; the measured cost was waiting, not thinking |
| Enforce report length with a Stop hook | The long reply is already shown when the hook fires; a rewrite adds text and a turn |
| Smaller tasks | Criteria and file counts did not predict implementer time (r = 0.15 and −0.11 over 30 tasks) |

## Consequences

Orchestra maintains about 60 lines adapted from another repository by hand. Projects need their gate commands pre-approved (doctor reports it) and their `CLAUDE.md` block refreshed (`init --claude-md --force CLAUDE.md`, doctor reports it). Metrics read local transcripts, whose format Claude Code may change; the parser tolerates missing fields, and its test pins the fields it reads.
