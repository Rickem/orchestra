---
name: feature-implementation
description: Use to implement one orchestra task file end to end - confirm scope and acceptance criteria, inspect existing code, plan, implement only the agreed scope test-first, run the project's checks, and report changed files, results and remaining risks.
---

# Feature implementation

Read `${CLAUDE_PLUGIN_ROOT}/standards/principles.md`, `${CLAUDE_PLUGIN_ROOT}/standards/quality-gates.md` and `${CLAUDE_PLUGIN_ROOT}/standards/concise-output.md` first.

## Inputs

- A task ID or task file path, or a parallel group from the sprint file. If no task file exists, create one with `/orchestra:sprint-planning` (a single `light` task is fine for a small change).
- `.orchestra/project.json` for gate commands.

## Steps

1. **Confirm.** Read the task. Stop if acceptance criteria are missing or ambiguous, if a `depends_on` task is not at least `verified`, or if another in-progress task owns the same files.
2. **Inspect.** Read the code the task touches and the nearest existing example of the same kind of change.
3. **Plan.** Write a short plan under `## Plan` in the task file: steps, tests to add, risks. For `standard` and `full` tiers use `superpowers:writing-plans` if available, but keep the plan in the task file rather than a separate plans folder, and skip that skill's commit steps. Ask the user only if the plan holds an open decision or departs from the requirements, ADRs or design. To find open decisions, take each value the code must produce or choose (a field, limit, default, message, status code, name) and name its source: the task, the requirements, an ADR, the design or existing code. A value with no source is an open decision. Put all of the task's open decisions in one ask, before coding. Otherwise record the plan and go on.
4. **Isolate.** A parallel group runs by default: once its tasks are ready, dispatch one `orchestra:implementer` per task in one message, each with `isolation: worktree`, at most four; then review each task as it reports. If other tasks are running, work in a separate worktree (`superpowers:using-git-worktrees`). Keep the worktree in a git-ignored folder or outside the repository, edit the task file there together with the code, and do not keep files the task does not own (a lockfile from an install, for example). Merging the branch back needs the user's approval.
5. **Implement.** Either dispatch the `orchestra:implementer` agent with the task path and the plugin root `${CLAUDE_PLUGIN_ROOT}`, or do it in the main session following that agent's rules: test-first (`superpowers:test-driven-development` if installed, otherwise `ecc:tdd-workflow`), only the files the task owns, no new dependency the task does not name, every caller the change must reach and the smallest change by its reuse order (agent steps 1 and 5).
   - UI work follows the build steps of `/orchestra:ui-design`, `docs/design/DESIGN.md` and `stack.ui`. If the implementer reports screens as `not captured`, do the capture round here before reporting.
   - Schema work uses reversible migrations; a destructive migration needs the user's approval first.
   - On a failing test or unexpected behaviour, use `superpowers:systematic-debugging` before changing code.
6. **Check.** While working, run only the touched test files and the typecheck; run each configured gate (`test`, `lint`, `typecheck`, `build`) once when the code is complete. Append each result to `## Verification log`. Never weaken or delete a test to pass.
7. **Status.** Set `implemented-unverified`. Do not set `verified`.
8. **Docs.** Update any document the change makes wrong.

## Output

The implementer's report (see `agents/implementer.md`), passed on as it is. When the main session implemented, the same shape.

## Gate

Next is `/orchestra:testing`, then `/orchestra:code-review`, then `/orchestra:ui-design review` for a UI task on the `standard` or `full` tier. No commit, push or merge without the user's approval.

The open-decision test in step 3 adapts the input-coverage check of jsmastery-pro/skills 2.0.0 (MIT, github.com/jsmastery-pro/skills).
