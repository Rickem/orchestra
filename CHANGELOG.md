# Changelog

## 0.6.0 — 2026-12-24

Measured first, on one project over its first 5 days on 0.5.0 (`METRICS_BASELINE.md`): half of the user's messages only said commit, push or start the next task. Mediums from the design review and from re-reviews waited for a "fix". An integration suite of 22–30 minutes ran 20 times over four tasks, about 8.6 hours.

- Fix without asking (`/orchestra:code-review`, Fix rounds): Critical, High and Medium from any review, and confirmed Lows of a few lines inside the task's files. At most two rounds, then open Mediums become tasks; an open Critical or High gets a third, then blocks. A Low fix causes no re-review, except one security check when it touches security-sensitive code. The user still decides on accepted risks, business rules and departures from approved documents.
- One fix round for all reviews: the design review runs alongside the code and security reviews, no longer after them.
- An approved sprint keeps going (`/orchestra:feature-implementation`, After verified): each verified task is committed locally and the next ready one starts. Push, merge, deploy, production changes, destructive migrations and credentials still need the user.
- Adding a file (`parallel-work.md`): a task may add a file it must reach to its `files` list and report it. Not protected paths, dependency manifests, token or theme files, or a file an active task lists.
- Slow gates (`quality-gates.md`): over 5 minutes, only affected tests run while working; the full suite runs once on the final code, by the verifier (or before `verified` on `light`). `verified` still needs that full pass. A slow command is listed under the gate's new optional `slow` key in `project.json`. Trade-off: some failures show up later.
- `/orchestra:metrics`: leaves out time the computer slept (Windows event log), which it reported as slow edits; labels a long wait on a file tool as an approval wait; counts go-ahead messages and fix rounds per task; counts a resumed session's copied entries once.
- Fix: `metrics` counted compaction summaries as your messages, missed most waits (bookkeeping entries sit just before your message) and could go negative on entries written late. It now also skips files older than `--since`. Waiting and message figures from earlier versions are not comparable.
- Partly reverses 0.4.0, which logged every Low, because the user asked for them to be fixed anyway. The round limit and no re-review for Lows keep the loop it stopped from coming back.
- Migration: refresh the `CLAUDE.md` block with `init --claude-md --force CLAUDE.md`. A sprint already running needs `Approved by` filled in its sprint file. `defaultTier` in an older `project.json` stays `standard` unless you change it.
- Not tested: a live sprint on 0.6.0. Compare go-ahead messages, fix rounds and checks per run from `metrics`.

## 0.5.0 — 2026-12-18

Why: after 13 days on orchestra 0.3.0, one project had 31 of 38 tasks accepted and about 52k lines of TypeScript, but nothing a user could run end to end. Its first 4 days were foundations and 4 spikes. 11 API tasks ran before the first screen, on day 11. 32 tasks were on `standard`, 24 of its 57 commits were accept, verify, record or fix, and acceptance waited on the user task by task (once overnight). A smaller project built with superpowers had a working demo in 2 days.

- Walking skeleton first (`sprint-planning` step 1): every sprint ends in something the user can run. The first sprint is the thinnest end-to-end path on the real stack, with the rest stubbed and each stub named. Spikes only when their answer could change the skeleton or a decision that is costly to reverse. Security controls are never stubbed on a path real users will reach. The `SPRINT` and `ROADMAP` templates carry the goal, the stubs and the demo.
- Acceptance once per sprint: at sprint end the main session runs the demo and asks once to accept the verified tasks (`sprint-planning`, `quality-gates.md`, `lifecycle.md`, the `CLAUDE.md` block). The `acceptance` gate is the verifier's check, not a stop for the user. Dependent tasks already started at `verified`.
- `light` is the default tier (task template, `defaultTier`). `standard` is for auth, authorization, payments, personal data, migrations, infrastructure, or a contract other tasks build on. A feature alone no longer means `standard`. Trade-off: `light` tasks skip the acceptance verifier and, for UI, the design review; code review and the gates still run.
- Unchanged: Low findings were already logged, not fixed, from 0.4.0.
- Migration: refresh the `CLAUDE.md` block with `init --claude-md --force CLAUDE.md`. Existing task files keep their tier.
- Not tested: a live sprint on 0.5.0. Compare the days to the first runnable demo and the user-wait minutes from `metrics`.

## 0.4.3 — 2026-12-13

From a review of jsmastery-pro/skills 2.0.0 (MIT), whose ideas are adapted and credited in each file; it is not an upstream.

- Fewer, batched questions: `concise-output.md` sorts each question first (find it in the repo, recommend a default, or ask what only the user knows) and asks at most four per message. `init`, `project-discovery` and `requirements` no longer ask one question at a time, which contradicted that rule. Across five projects the main session asked 41–52 questions, open 1,156–1,492 minutes in total, most answered with the recommended option (`METRICS_BASELINE.md`).
- Open-decision test: `feature-implementation` step 3 names a source for each value the code must produce or choose; a value with no source is an open decision, asked once before coding. The implementer reports such a value instead of picking one. Aim: fewer "spec wrong" findings and review rounds.
- `validate-factory` checks that rules copied into several files still match (`<!-- contract:NAME -->` markers). First use: the no-prompt shell rules in `implementer.md` and `acceptance-verifier.md`, the fix for approval waits of 456–663 minutes.
- Not tested: a live lifecycle run on 0.4.3. Compare `metrics --since <install date>` after a sprint: main-session questions and minutes open, review rounds per task.

## 0.4.2 — 2026-12-12

- Fix: `doctor --upstream` reported a major graphify release, 1.0.0, that does not exist. The repository's `v1.0.0` tag is from April 2026 (package 0.1.10) and was never published; the highest tag is not always the latest release. An upstream can now name a package registry in the manifest (`releaseSource`), which wins over tags; graphify reads PyPI (`graphifyy`). The others keep release tags.
- Assessment of the real graphify update, 0.9.114 to 0.9.129: every interface orchestra uses is unchanged; install, a code-only build of the sample project and `graphify explain` worked in a scratch environment. Cached code extractions re-run once on the next `--update` (no LLM). Not installed; the pin stays at 0.9.114.
- Not tested: the full `/graphify` pipeline on 0.9.129.

## 0.4.1 — 2026-12-12

- `doctor --upstream` compares each upstream's pinned version with its latest release tag (`git ls-remote`, read-only): `ok` when current, `info` for a minor or patch release, `warn` for a major one. Below 1.0 a minor step counts as major. Nothing is installed. Without the flag the doctor stays offline.
- Monthly routine (`MAINTENANCE.md`) and `UPDATE_GUIDE.md` use it. Before this, a new release was found only by chance.
- First run, 2026-12-12: ECC current at 2.2.3; gstack 1.110.3.0 and superpowers 7.1.0 available (minor); graphify 1.0.0 available (major, pinned 0.9.114). None assessed yet.
- Not tested: tag formats other than `v1.2.3` and `1.2.3.4`, which are ignored and reported as unreadable.

## 0.4.0 — 2026-12-12

Measured first: across five projects the main session was busy 10–40 hours and stood waiting about as long again, on the user, on prompts and on review loops. Agent run time was small. Figures in `docs/governance/METRICS_BASELINE.md`.

- `/orchestra:metrics` measures the main session: time working, time waiting on you, questions and the minutes they stayed open, and main-session commands stuck on a prompt.
- Shell rule for the main session (`CLAUDE.md` block): change files with Edit/Write, one command per call. Main-session chains waited on prompts for up to 36 hours.
- Review fix round (`/orchestra:code-review`, `standards/severity.md`): fix Critical, High and Medium in one round; Low only if the user asks; then one re-review of the fix diff only, by the reviewers whose findings were fixed. A new Critical or High is the only reason for another round. Security review runs alongside both axes when the task needs one. One task had four review rounds and six full gate runs after a first review with no High.
- Plan approval only for an open decision or a departure from approved documents; a step's decisions go in one ask before it starts (`feature-implementation`, `lifecycle.md`, `concise-output.md`).
- A sprint's parallel group runs in parallel by default: one implementer per task, each in its own worktree, at most four (`feature-implementation`, `sprint-planning`, `parallel-work.md`).
- Migration: refresh the `CLAUDE.md` block with `init --claude-md --force CLAUDE.md` (replaces the block only).
- Fewer Low findings get fixed and fewer plans are shown for approval: chosen by the user to cut waiting.
- Not tested: a live lifecycle run on 0.4.0. Compare `metrics --since <install date>` after a sprint: main-session waiting, questions, review rounds per task in the verification logs.

## 0.3.4 — 2026-12-11

- Fix: the doctor checked a chained gate command (`a && b`) as one command, so a rule for its first part marked the whole chain approved, and its fix suggested one rule for the whole chain, which Claude Code never matches. It now checks each part and suggests one `Bash(<part> *)` rule per unapproved part. `/orchestra:init` offers rules the same way.
- Found by running the doctor on a project whose test gate is `pnpm -r test && pnpm --filter api test:integration`.

## 0.3.3 — 2026-12-11

- Review evidence (`standards/severity.md`, `/orchestra:code-review`): every defect finding names a concrete case or is dropped; "unused" needs a repository-wide search; scale is judged against the load the project expects, stated in the review.
- Three smells in `standards/code-smells.md`: reinvented helper, hand-rolled standard library, dependency for a few lines. They let review catch what the implementer's reuse order (0.3.2) should prevent.
- `shortcut: <limit>, <when to upgrade>` comments (`standards/concise-output.md`): the implementer marks a simpler choice with a known limit; review treats it as a decision unless the expected load crosses it; `/orchestra:project-handover` collects them into known issues and flags those without a trigger.
- Adapted from ponytail 5.3.3 (MIT), credited in each file.
- Metrics it should move: fewer review findings dropped as unfounded or reopened, the same code-lines/run trend as 0.3.2. `metrics.mjs` does not count findings yet; compare `docs/quality/REVIEW_LOG.md` by hand.
- Not tested: a live review or handover on 0.3.3. The handover grep was run on test repositories only.

## 0.3.2 — 2026-12-11

- Implementer (and the main-session path of `/orchestra:feature-implementation`): before editing, list every place the change must reach (callers found by a repository-wide search, tests, fixtures, config); a bug is fixed once in the shared code. Then the smallest change by a reuse order: leave out what no criterion needs, then the project's own code, the standard library, an installed dependency, the least new code. Never cuts validation, data-loss handling, security or accessibility.
- Adapted from ponytail 5.3.3 (MIT), credited in `agents/implementer.md`; not an upstream, as in ADR-0004.
- Metric it should move: `code lines/run` of the implementer (baseline in `docs/governance/METRICS_BASELINE.md`), with test lines, criteria met and review findings not getting worse.
- Not tested: whether it moves the metric. Compare with `metrics --since <install date>` after a sprint.

## 0.3.1 — 2026-12-11

- `/orchestra:metrics` measures diff size: median lines added and removed per agent run, code apart from tests, docs left out. Computed from the Edit, MultiEdit and Write inputs in the transcripts, since subagent transcripts keep no patch. A whole-file overwrite of a file the run had not written counts every line as added; the report states how many there were. Lines written through the shell are not counted.
- Purpose: the before-figure for the lean-change proposals from the ponytail review. Baseline row added to `docs/governance/METRICS_BASELINE.md`.

## 0.3.0 — 2026-12-03

Measured before changing: see `docs/governance/METRICS_BASELINE.md` and ADR-0004.

- New `/orchestra:metrics` (`scripts/metrics.mjs`): run time per agent, commands stuck waiting for approval, check commands per run, report and reply length, from local transcripts.
- New `/orchestra:retro`: ranks measured costs and review misses and proposes fixes (pre-approved commands, automated checks over written rules, pointers over exploration). Applies nothing without approval.
- No waiting on prompts: implementer and verifier change files with Edit/Write, run only gate commands, single-file forms, read-only git and pre-approved commands, and otherwise report `blocked`. Doctor lists gate commands that would prompt; `init` offers to pre-approve them. One command per shell call, since a chain prompts unless every part is pre-approved. Implementer stops after three failed fix attempts.
- Tests run once: focused test files and typecheck while working, each gate once at the end. `/orchestra:testing` logs a code fingerprint (`scripts/code-state.mjs`); the verifier always reruns tests and reuses lint, typecheck and build results only on identical code.
- Reports have one shape everywhere: 🔴 Urgent, 🟡 Needs you, 🟢 Done, Not checked, about 80 words. The project `CLAUDE.md` block carries it, so it governs the main session's replies too.
- Code review has two axes in parallel: code (ECC reviewers, plus the new `standards/code-smells.md` baseline and `standards/test-quality.md`) and spec (new `spec-reviewer` agent: missing, unrequested or wrong work against the acceptance criteria).
- Practices adapted from Matt Pocock's skills (MIT), credited in each file; his repository is not an upstream.
- Unchanged on purpose: agents keep the session model; task slicing (size did not predict time); the verifier's edge-case probing.
- Migration: run the doctor. Pre-approve the gate commands it lists, and refresh the `CLAUDE.md` block with `init --claude-md --force CLAUDE.md` (replaces the block only).
- Not tested: a live lifecycle run on 0.3.0; whether the metrics move. Compare with `metrics --since <install date>` after a sprint.

## 0.2.0 — 2026-11-26

- New skill `/orchestra:ui-design` with three modes: `direct` (direction, tokens, components, interactions and screen states before code), `build` (design discipline during a UI task) and `review` (evidence-based review of the rendered result; reports only). Covers websites, web apps and Flutter. Ten reference files, no scripts, no runtime dependency on any source skill.
- Routing: UI design is owned by the new skill. gstack `/plan-design-review` and `/design-review` run only on the user's request; `/design-review` is now pinned in the manifest. Reasons in ADR-0003.
- New rule, standard and full tiers: a task that touches UI needs an approved `docs/design/DESIGN.md` before it is planned and a passing `/orchestra:ui-design review` after code review. No new key in `project.json`. The light tier is unchanged.
- Two on-demand templates: `design/DESIGN.md`, `design/SCREENS.md`.
- `architecture`, `sprint-planning`, `feature-implementation`, `code-review`, the `implementer` agent and the severity, lifecycle and quality-gates standards point at the new skill.
- Migration: an existing project on the standard or full tier runs `/orchestra:ui-design direct` once to create `docs/design/` before planning further UI tasks.
- Not tested: `build` and `review` with real screenshots on a project; the constrained use of the two gstack design skills. `init` still does not detect Flutter; the skill reads `pubspec.yaml` itself.

## 0.1.5 — 2026-11-21

- Manifest: gstack pinned at 1.102.1.0 (upgraded from 1.91.295.0). The gstack route tests predate the upgrade and were not rerun.
- graphify CLI on the build machine upgraded to 0.9.114, matching the skill; the Windows file-lock workaround is documented in the compatibility notes.
- Update guide: pending items refreshed, including gstack's unfinished settings-hook update.

## 0.1.4 — 2026-11-21

Fixes from running the superpowers, gstack and graphify routes live.

- `testing` and `sprint-planning` now actually point to `superpowers:verification-before-completion` and `superpowers:dispatching-parallel-agents`; the routing table named them but no skill did.
- `feature-implementation`: names the test-first skill on the main-session path; plans stay in the task file; worktree, lockfile and merge rules stated.
- New "Rules when a routed skill runs" in the routing standard: orchestra's approval rules win, routed output is kept under a clear heading, other projects' details are never used, mid-workflow upgrade offers are declined.
- gstack routes: `testing` passes the URL and criteria to `/qa-only` and records the report path; `requirements`, `architecture` and `project-discovery` say what the gstack reviews write and where; `release` notes that `/ship` has no approval stop of its own.
- graphify route: size threshold, measured cost, where the report is and how to query it; `project-handover` falls back to a full build.
- Doctor: reports a graphify CLI that is older than the installed graphify skill.

## 0.1.3 — 2026-11-21

Fixes from running every workflow live in two test sessions.

- Status order made consistent: command gates, then review, then acceptance. `testing` now ends at `in-review`; `code-review` ends by setting `verified` (light tier) or dispatching the acceptance verifier (standard, full). The verifier no longer sets `verified` while a required review is pending.
- A test command that runs zero tests no longer counts as a passing gate.
- `implementer`: verification-log line format stated; it no longer ticks acceptance checkboxes.
- `architecture`: states that the ECC architect is read-only and the main session writes the files; handles a stack already fixed by the brief; undecided choices keep an ADR `proposed`.
- `requirements` and `product-manager`: exact Status line wording; one numbering for open questions.
- `code-review`: task files and the review log are left out of the diff; cited line numbers are checked.
- `init`: writes the current factory version into `project.json`; skips questions the brief answers; dry run can preview the `CLAUDE.md` change.
- Smaller clarifications in `security-review`, `project-handover`, `sprint-planning` and `project-discovery`.
- Sample project: T-003 implemented, reviewed and verified through the live workflows.

## 0.1.2 — 2026-11-21

- Guard hook: secrets files and credential-like content are now blocked in every permission mode. A second live test showed a hook "ask" is also resolved without a prompt in accept-edits mode.
- Guard hook: protected paths ask only in the default and plan modes and are blocked in all others. `hooks.unattended: "ask"` restores asking for protected paths only; it never applies to secrets.
- Lesson L-002 recorded: bump the version for every change that reaches an installed copy.

## 0.1.1 — 2026-11-21

- Guard hook: blocks instead of asking in unattended permission modes (auto, bypassPermissions, dontAsk). Found in the first live test: Claude Code resolved the hook's "ask" without a prompt in auto mode, so a secrets-file write went through.
- Guard hook: the project is located from the target file's path, not only the session directory.
- New project setting `hooks.unattended` (`deny` by default) and the `ORCHESTRA_GUARD_TRACE` debug variable.
- Migration: none needed; existing projects get the safer default.

## 0.1.0 — 2026-11-21

First version.

- Plugin packaging with 13 skills, 3 agents, 8 standards, 18 templates and 1 guard hook.
- Scripts: `init-project`, `board`, `doctor`, `validate-factory`.
- Integration manifest pinning ECC 2.2.3, gstack 1.91.295.0, superpowers 7.0.2 and graphify 0.9.114.
- Sample project with one feature taken from requirements to independent verification.
- Lesson L-001 applied: gate commands are run once before being recorded.
