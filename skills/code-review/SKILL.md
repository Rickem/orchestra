---
name: code-review
description: Use to get an independent review of an orchestra task's actual diff on two axes - code (correctness, security, data integrity, regressions, design) and spec (does it build what the task asked) - with findings by severity logged to the review log. Reports only; does not change code unless asked to fix findings.
---

# Code review

Read `${CLAUDE_PLUGIN_ROOT}/standards/severity.md` and `${CLAUDE_PLUGIN_ROOT}/standards/concise-output.md` first.

Two axes, reviewed apart so a pass on one cannot hide a failure on the other: **code** (is it correct, safe and well made?) and **spec** (does it build what the task asked for?).

## Inputs

- The diff: a branch, commit range or working tree (`git diff`). Review the diff itself, never a description of it.
- The task file, for scope and acceptance criteria.

## Steps

1. **Get the diff.** `git diff <base>...HEAD` or `git diff` for uncommitted work. If there is no diff, stop. Review code, tests and configuration; leave task files and the review log out of it.
2. **Dispatch both axes in one message**, so they run in parallel, together with `/orchestra:security-review` when the task needs one (see the lifecycle standard), so one fix round covers every finding. Each runs in a fresh context without the implementer's explanation. Give pointers (the diff command, file paths), not pasted content, and ask each for under 400 words.
   - **Code axis:** `ecc:code-reviewer`, plus the language-specific ECC reviewer that matches the stack (for example `ecc:typescript-reviewer`). Point it at the project's documented standards (`CONTRIBUTING.md`, coding-standards files, ADRs), `${CLAUDE_PLUGIN_ROOT}/standards/code-smells.md` as a judgement-call baseline the project's standards override, and `${CLAUDE_PLUGIN_ROOT}/standards/test-quality.md` for the tests in the diff. Ask it for a concrete case per finding and to state the load it assumed, as `${CLAUDE_PLUGIN_ROOT}/standards/severity.md` requires. Fallback when ECC is missing: the built-in `/code-review`.
   - **Spec axis:** `orchestra:spec-reviewer` with the diff command and the task path.
   Ask for line numbers of the source file, not of the diff, and check any cited line before logging it. Do not also run gstack `/review` on the same diff; one owner per review.
3. **Check scope.** Flag any changed file outside the task's `files` list.
4. **Classify.** Give each finding a severity, mark it confirmed or potential, and keep its axis (`code` or `spec`). Drop style nits a linter would catch, defect findings with no concrete case, "unused" claims you have not confirmed by a repository-wide search, and findings on a `shortcut:` comment whose limit the expected load does not cross (rules in `severity.md`).
5. **Log.** Append a block to `docs/quality/REVIEW_LOG.md`: date, task, reviewer, scope and limits, one line per finding, result.
6. **Do not edit code.** Fixes go through `/orchestra:feature-implementation`, in one round (below).

## Output

Findings, one line each, most severe first:

`[Severity][confirmed|potential][code|spec] path:line — problem. Fix: action.`

Then one line: `🔴 Urgent: blocked (N Critical, N High)` or `🟢 Done: Result: pass (N Medium, N Low)`. The review log keeps the plain `Result:` line.

## Fix round

- Fix every Critical, High and Medium finding in one round. Low and Informational findings stay in the log; fix them only if the user asks.
- Then run each gate once, and re-review only the fix diff, with the reviewers whose findings were fixed. One re-review: a new Critical or High starts another round; anything lower is logged and ends the loop.

## Gate

Any open Critical or High finding blocks the task. Only the user can waive one; record the waiver and reason in the review log.

## After a pass

1. If the task needs a security review (see the lifecycle standard) and none is logged for this change, run `/orchestra:security-review` first.
2. If the task touches UI and its tier is `standard` or `full`, run `/orchestra:ui-design review` next. It must pass, and it takes over the two steps below.
3. `light` tier: set the task to `verified` and add a verification-log line naming the review.
4. `standard` and `full` tiers: run `node "${CLAUDE_PLUGIN_ROOT}/scripts/code-state.mjs" --project .`, then dispatch `orchestra:acceptance-verifier` with the task path and the printed `state:<hash>`. It rechecks every criterion itself and sets `verified`.
