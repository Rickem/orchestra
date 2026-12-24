---
name: code-review
description: Use to get an independent review of an orchestra task's actual diff on two axes - code (correctness, security, data integrity, regressions, design) and spec (does it build what the task asked) - with findings by severity logged to the review log. The review itself changes no code; a task's findings then go through a fix round without asking, and a review with no task only reports.
---

# Code review

Read `${CLAUDE_PLUGIN_ROOT}/standards/severity.md` and `${CLAUDE_PLUGIN_ROOT}/standards/concise-output.md` first.

Two axes, reviewed apart so a pass on one cannot hide a failure on the other: **code** (is it correct, safe and well made?) and **spec** (does it build what the task asked for?).

## Inputs

- The diff: a branch, commit range or working tree (`git diff`). Review the diff itself, never a description of it.
- The task file, for scope and acceptance criteria.

## Steps

1. **Get the diff.** `git diff <base>...HEAD` or `git diff` for uncommitted work. If there is no diff, stop. Review code, tests and configuration; leave task files and the review log out of it.
2. **Dispatch both axes in one message**, so they run in parallel, together with `/orchestra:security-review` when the task needs one (see the lifecycle standard). For a UI task on the `standard` or `full` tier, start `/orchestra:ui-design review` at the same time: take its captures while the other reviewers read. Wait for every review before fixing, so one fix round covers every finding. Each runs in a fresh context without the implementer's explanation. Give pointers (the diff command, file paths), not pasted content, and ask each for under 400 words.
   - **Code axis:** `ecc:code-reviewer`, plus the language-specific ECC reviewer that matches the stack (for example `ecc:typescript-reviewer`). Point it at the project's documented standards (`CONTRIBUTING.md`, coding-standards files, ADRs), `${CLAUDE_PLUGIN_ROOT}/standards/code-smells.md` as a judgement-call baseline the project's standards override, and `${CLAUDE_PLUGIN_ROOT}/standards/test-quality.md` for the tests in the diff. Ask it for a concrete case per finding and to state the load it assumed, as `${CLAUDE_PLUGIN_ROOT}/standards/severity.md` requires. Fallback when ECC is missing: the built-in `/code-review`.
   - **Spec axis:** `orchestra:spec-reviewer` with the diff command and the task path.
   Ask for line numbers of the source file, not of the diff, and check any cited line before logging it. Do not also run gstack `/review` on the same diff; one owner per review.
3. **Check scope.** Flag any changed file outside the task's `files` list, and any file added to that list during the task that the change did not need.
4. **Classify.** Give each finding a severity, mark it confirmed or potential, and keep its axis (`code` or `spec`). Drop style nits a linter would catch, defect findings with no concrete case, "unused" claims you have not confirmed by a repository-wide search, and findings on a `shortcut:` comment whose limit the expected load does not cross (rules in `severity.md`).
5. **Log.** Append a block to `docs/quality/REVIEW_LOG.md`: date, task, reviewer, scope and limits, one line per finding, result.
6. **Reviewers do not edit code.** Fixes go through `/orchestra:feature-implementation`, in the fix rounds below. With no task, report the findings and stop.

## Output

Findings, one line each, most severe first:

`[Severity][confirmed|potential][code|spec] path:line — problem. Fix: action.`

Then one line: `🔴 Urgent: blocked (N Critical, N High)` or `🟢 Done: Result: pass (N Medium, N Low)`. The review log keeps the plain `Result:` line.

## Fix rounds

Start at once; do not ask whether to fix. This covers code, spec, security and design findings alike, from a first review or a re-review.

1. **Round 1.** Fix every Critical, High and Medium. Fix a Low too when it is confirmed, a few lines, and inside the task's files. Leave other Lows and Informational findings in the log.
2. **Check.** Run each gate once (a slow gate: affected tests only, see `quality-gates.md`), then re-review only the fix diff, with the reviewers whose Critical, High or Medium findings were fixed, and any required reviewer whose area a fix touches (a code fix in auth code also goes to the security reviewer). A Low fix causes no re-review, except in security-sensitive code (authentication, authorization, payments, personal data, secrets): the security reviewer checks that fix once.
3. **Round 2,** only if the re-review finds a new or unresolved Critical, High or Medium: fix, check and re-review the same way.
4. **Stop.** After round 2, log each open Medium as a follow-up task and go on. An open Critical or High gets one more round; if it is still open after that, stop and report the task blocked.

Log each round in the review log under the heading `## YYYY-MM-DD — T-000 — fix round N`.

Ask the user only when a fix needs a decision that is theirs: accepting a risk instead of fixing it, a business rule no document settles, or a departure from an approved requirement, ADR or design. Fix the other findings meanwhile and put those decisions in one ask.

## Gate

Any open Critical or High finding blocks the task. Only the user can waive one; record the waiver and reason in the review log.

## After a pass

1. If the task needs a security review (see the lifecycle standard) and none is logged for this change, run `/orchestra:security-review` first.
2. If the task touches UI and its tier is `standard` or `full`, `/orchestra:ui-design review` must have passed too; run it now if it has not.
3. `light` tier: run in full any slow gate still owed, on the final code. When it passes, set the task to `verified` and add a verification-log line naming the review.
4. `standard` and `full` tiers: run `node "${CLAUDE_PLUGIN_ROOT}/scripts/code-state.mjs" --project .`, then dispatch `orchestra:acceptance-verifier` with the task path and the printed `state:<hash>`. It rechecks every criterion itself, runs any slow gate still owed, and sets `verified`.
5. Once `verified`, go to "After verified" in `/orchestra:feature-implementation`.
