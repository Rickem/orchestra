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
3. **Plan.** Write a short plan under `## Plan` in the task file: steps, tests to add, risks. For `standard` and `full` tiers use `superpowers:writing-plans` if available, but keep the plan in the task file rather than a separate plans folder, and skip that skill's commit steps. Ask the user only if the plan holds an open decision or departs from the requirements, ADRs or design. To find open decisions, take each value the code must produce or choose (a field, limit, default, message, status code, name) and name its source: the task, the requirements, an ADR, the design or existing code. A value with no source is an open decision. Put all of the task's open decisions in one ask, before coding (in an approved sprint with other tasks ready, follow "After verified", step 3). Otherwise record the plan and go on.
4. **Isolate.** A parallel group runs by default: once its tasks are ready, dispatch one `orchestra:implementer` per task in one message, each with `isolation: worktree`, at most four; then review each task as it reports. If other tasks are running, work in a separate worktree (`superpowers:using-git-worktrees`). Keep the worktree in a git-ignored folder or outside the repository, edit the task file there together with the code, and do not keep files the task does not own (a lockfile from an install, for example). Give each implementer the files the other running tasks own. Merging branches back needs the user's approval: ask once for the whole group.
5. **Implement.** Either dispatch the `orchestra:implementer` agent with the task path and the plugin root `${CLAUDE_PLUGIN_ROOT}`, or do it in the main session following that agent's rules: test-first (`superpowers:test-driven-development` if installed, otherwise `ecc:tdd-workflow`), only the files the task owns or adds under `parallel-work.md` (Adding a file), no new dependency the task does not name, every caller the change must reach and the smallest change by its reuse order (agent steps 1 and 5).
   - UI work follows the build steps of `/orchestra:ui-design`, `docs/design/DESIGN.md` and `stack.ui`. If the implementer reports screens as `not captured`, do the capture round here before reporting.
   - Schema work uses reversible migrations; a destructive migration needs the user's approval first.
   - On a failing test or unexpected behaviour, use `superpowers:systematic-debugging` before changing code.
6. **Check.** While working, run only the touched test files and the typecheck; run each configured gate (`test`, `lint`, `typecheck`, `build`) once when the code is complete; for a slow gate, only the affected tests (`quality-gates.md`, Slow gates). Append each result to `## Verification log`. Never weaken or delete a test to pass.
7. **Status.** Set `implemented-unverified`. Do not set `verified`.
8. **Docs.** Update any document the change makes wrong.

## Output

The implementer's report (see `agents/implementer.md`), passed on as it is. When the main session implemented, the same shape.

## Gate

A fix round started by `/orchestra:code-review` returns there after its fixes; it does not start testing and review over. Otherwise next, without asking: `/orchestra:testing`, then `/orchestra:code-review`, which runs the security and design reviews the task needs and the fix rounds. No push or merge without the user's approval.

## After verified

For a task in a sprint the user approved (`Approved by` is filled in the sprint file), do this without asking:

1. **Commit locally.** Only the files in the task's `files` list, its task file, the review log, the documents it updated, and `.orchestra/project.json` if you recorded a slow gate: `git add -- <paths>` for new files, then `git commit --only -m <message> -- <paths>`, so anything the user had staged stays out. Never `git add -A` or `git commit -a`. If a file also holds someone else's changes, do not commit it; report it. Never bypass a commit hook.
2. **Start the next task** that is `not-started` with every dependency `verified` and its code on the branch the task starts from (a dependency in an unmerged worktree is not ready), and no file shared with a running task. A `blocked` task with uncommitted code counts as running: the next task works in its own worktree and avoids its files. Check the `files` lists in running worktrees too: tasks add files there. A ready parallel group starts together. Skip this if the user asked for this task only, or another session is already running the sprint.
3. **A task that waits on the user** is set to `blocked` with its question or missing approval. While another task is ready, go on with it; when none is, put everything open in one ask, worktree merges included. When the answer comes, or a file it waited for is free, set the task back to `not-started` (or `in-progress` if it has code) and resume it.

Stop when no task is ready or at the sprint end. Push, merge, deploy, a production change, a destructive migration and credentials always wait for the user. Do not ask to push after each task; state the number of unpushed commits when you stop.

For a task outside an approved sprint, ask once before committing.

The open-decision test in step 3 adapts the input-coverage check of jsmastery-pro/skills 2.0.0 (MIT, github.com/jsmastery-pro/skills).
