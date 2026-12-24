<!-- orchestra:start -->
## Orchestra

This project uses the orchestra software factory.

- Project configuration: `.orchestra/project.json` (stack, quality gates, protected paths).
- Tasks: `docs/development/tasks/`. Status moves only on evidence; only the user sets `accepted`, once per sprint at the demo, never task by task. Dependent tasks start at `verified`.
- Decisions: `docs/architecture/decisions/` (ADRs). Project decisions override factory defaults.
- Workflows: `/orchestra:project-discovery`, `:requirements`, `:architecture`, `:ui-design`, `:sprint-planning`, `:feature-implementation`, `:testing`, `:code-review`, `:security-review`, `:release`, `:project-handover`, `:board`, `:metrics`, `:retro`. Only the user can start `:init` and `:release`.
- Never state that a check passed unless it was run and the result seen.
- Reports to the user, most urgent first, about 80 words, only the lines that apply plus `Not checked`:
  `🔴 Urgent:` blocks progress now (failing gate, Critical/High finding, waiting approval) · `🟡 Needs you:` a decision or risk · `🟢 Done:` result with the path to its evidence · `Not checked:` what was not verified.
  Pass an agent's report on as it is. One line per finding; code comments only for a non-obvious why.
- Shell, main session included: change files with Edit/Write, never with redirection, heredoc scripts, `sed -i` or `rm`; one command per call, no `&&`, `;` or pipes. A command the settings do not pre-approve waits on a prompt until someone looks.
- Do not ask whether to fix review findings, commit a verified task or start the next one: in an approved sprint, fix (`/orchestra:code-review`, Fix rounds), commit locally and go on (`/orchestra:feature-implementation`, After verified).
- Ask before pushing, merging, deploying, changing production, deleting data, changing credentials or overwriting existing files.
<!-- orchestra:end -->
