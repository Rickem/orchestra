---
name: sprint-planning
description: Use to break approved requirements and architecture into small, independently verifiable task files with unique IDs, dependencies, file ownership, acceptance criteria and verification steps, and to identify which tasks can safely run in parallel.
---

# Sprint planning

Read `${CLAUDE_PLUGIN_ROOT}/standards/principles.md`, `${CLAUDE_PLUGIN_ROOT}/standards/parallel-work.md` and `${CLAUDE_PLUGIN_ROOT}/standards/concise-output.md` first.

## Inputs

- Approved requirements and accepted ADRs (for the `light` tier, a clear request from the user is enough).
- `paths.tasks` from `.orchestra/project.json` (default `docs/development/tasks`).

If the project already uses an issue tracker, keep tasks there and create task files only as local working copies that link to the issue.

## Steps

1. **Sprint goal.** Every sprint ends in something the user can run: a flow working end to end, not a finished layer. Write the goal as that demo.
   - **First sprint: walking skeleton.** The thinnest path a user can run through every part the product has (for example screen → API → database → back), on the real stack and deployed where the architecture says. Stub anything the path does not need yet (printing, offline mode, payments, notifications) and name each stub in its task. Foundations the path does not use wait for a later sprint.
   - **Spikes.** Plan a spike only when its answer could change the skeleton or a decision that is costly to reverse. Otherwise schedule it later, beside feature work.
   - Never stub a security control on a path real users will reach; a stubbed sign-in stays out of any release.
2. **Slice.** One task is one reviewable change: about a day of work or less, one purpose. Split anything broader before writing it down.
3. **Write task files.** Copy `${CLAUDE_PLUGIN_ROOT}/templates/development/TASK.md` to `<tasks>/T-NNN-slug.md`. IDs are sequential and never reused. Fill every section; acceptance criteria come from the requirement they trace to (`requirement: FR-001`).
4. **Own files.** List in `files`, as an inline list such as `[src/a.js, test/a.test.js]`, the files or modules the task may edit. No two tasks that could run at the same time may share an entry. A UI task names its screens from `docs/design/SCREENS.md` under `## Scope`, never in `files`; token and theme files get one owning task.
5. **Order.** Fill `depends_on`. Put shared interfaces (types, schemas, API contracts) in their own task, first. A contract already fixed in the architecture document needs no separate task. Order the rest so the first screen a user can open comes as early as the dependencies allow, not after every API task.
6. **Group for parallel work.** Tasks with no dependency between them and no shared files form a parallel group. State the group in the sprint file. `/orchestra:feature-implementation` runs a ready group in parallel by default, one implementer per task in its own worktree.
7. **Tier.** Set `tier` per task using `${CLAUDE_PLUGIN_ROOT}/standards/lifecycle.md`. `light` is the default. Anything touching auth, payments, personal data, migrations or infrastructure, or a contract other tasks build on, is at least `standard`. Do not create UI tasks on `standard` or `full` without an approved `docs/design/DESIGN.md`; run `/orchestra:ui-design direct` first. Such tasks need a design review alongside code review.
8. **Sprint file.** Write `docs/development/SPRINTS/sprint-NN.md` from the SPRINT template (create the folder if needed; leave the end date blank if none is set) and update `ROADMAP.md`.
9. **Check.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/board.mjs" --project . --check` and fix anything it reports (bad status, missing dependency, overlapping files).

## Output

Task files, sprint file, and a report: sprint goal (the demo), task count, parallel groups, stubs, risks.

## Gate

The user approves the sprint before implementation starts. Say what the approval covers: each verified task is committed locally and the next one starts without asking; pushes, merges, deployments and production changes still need their OK. Then fill `Approved by` with the date, and commit the plan locally with `git commit --only -- <plan files>` (`git add` new ones first).

## Sprint end

When every task in the sprint is `verified` or `blocked`, run the demo yourself, fill `Demo` and `Outcome` in the sprint file, and ask the user once to accept the verified tasks, with how to run the demo. Set `accepted` on what they accept. Never ask for acceptance task by task: dependent tasks start at `verified`, so work does not wait on it.
