# Metrics baseline (factory 0.2.0)

Measured 2026-12-03 with `scripts/metrics.mjs` on three projects built with orchestra 0.1.x–0.2.0, before the 0.3.0 changes. Project names are withheld. Compare later runs with `--since <the date 0.3.0 was installed>`.

| Measure | Project A | Project B | Project C |
|---|---|---|---|
| Implementer runs | 30 | 7 | 0 |
| Implementer run time, median / p90 | 35 / 110 min | 44 / 635 min | — |
| Implementer time stuck in single calls | 547 min (8 calls) | 663 min (2 calls) | — |
| of which waiting for approval | 456 min | 663 min | — |
| Check commands per implementer run (median) | 30 | 22 | — |
| Verifier run time, median | 17 min | — | 13 min |
| Verifier check commands per run | 10 | — | 10 |
| Agent report lines, p90 (implementer / verifier) | 40 / 30 | 31 / — | — / 13 |
| Main-session replies, median / p90 words | 220 / 370 | 247 / 518 | 118 / 331 |
| Lines added / removed per implementer run, median, code · tests (measured 2026-12-11, 0.3.1) | +503/-15 · +480/-7 | +142/-0 · +209/-0 | — |
| of those, whole-file overwrites counted as all-new (all runs) | 38 | 23 | — |

## Findings

1. **Approval waits are the largest single cost.** Quick commands (`rm -rf`, `cat >> file <<EOF`, `sed -i`, and gate commands not on the allowlist) run by background agents waited up to 10 hours for a permission prompt the user did not see.
2. **The full suite runs many times per task.** 22–30 check commands per implementer run, against four configured gates.
3. **The 15-line report limit is not met.** Agent reports reach 30–40 lines at p90; the main session's replies, which no orchestra rule sized, run 330–520 words at p90.
4. **Task size does not predict implementer time.** Over 30 tasks in project A, acceptance-criteria count (r = 0.15) and owned-file count (r = −0.11) barely track active minutes, so 0.3.0 leaves task slicing unchanged. Later tasks took longer as the codebase grew; watch that through the retro's navigation finding.

## Main session (factory 0.3.x, measured 2026-12-12)

Measured with the main-session split added in 0.4.0, all runs to date. Busy is gaps of 5 minutes or less; waiting is gaps of up to an hour that end at the user's message or answer.

| Measure | Project F | Project D | Project E |
|---|---|---|---|
| Main session busy | 619 min | 1571 min | 977 min |
| Waiting on the user | 328 min | 329 min | 316 min |
| Questions, minutes open | 41, 1492 min | 52, 1156 min | 0 |
| Longest main-session stall | 91 min | 487 min (approval wait) | 2137 min |

5. **The work waits more than it runs.** Agent run time is small next to the main session's waits: questions (most answered with the recommended option), plan approvals and prompts on main-session shell chains.
6. **Review loops.** One task passed its first review with no High, then had every finding fixed, three more review rounds and six full gate runs.
