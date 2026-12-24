---
name: metrics
description: Use to measure how orchestra runs spend their time on this project - run time per agent, main-session time working versus waiting on the user, commands stuck waiting for approval, check commands per run, and report and reply length - from the local session transcripts. Use before and after any change to the factory, and as the input to /orchestra:retro.
---

# Metrics

Read-only. Reads this project's Claude Code session transcripts under `~/.claude/projects/` and writes nothing.

## Commands

| Goal | Command |
|---|---|
| Summary table | `node "${CLAUDE_PLUGIN_ROOT}/scripts/metrics.mjs" --project .` |
| Only runs since a date | add `--since 2026-12-01` |
| Raw numbers for comparison | add `--json` |

## Reading it

- **median / p90 / total**: minutes of agent run time. Idle gaps between follow-up messages are excluded; approval waits are included.
- **stuck**: minutes in single tool calls over 10 minutes. `approval wait` means the command was quick but sat waiting for a permission prompt nobody saw; `slow command` means it really ran that long.
- **Sleep**: time the computer slept during a call is left out of every figure and shown once. Read from the Windows event log, as far back as it goes; on other systems the report says sleep was not measured.
- **Main session**: `busy` is time Claude worked (gaps of 5 minutes or less); `waiting on you` is gaps of up to an hour that end at your message or your answer to a question; longer gaps are you away and not counted. Questions are counted apart, with the minutes they stayed open. `only a go-ahead` counts your short messages that start with a word like yes, commit, push, start or fix: an estimate of the approvals that carried no decision. Main-session commands stuck on a prompt appear under stuck commands.
- **Fix rounds**: headings in `docs/quality/REVIEW_LOG.md` that name a task and a fix round or re-review. More than two on one task means the stop rule in `/orchestra:code-review` was not followed.
- **checks/run**: test, lint, typecheck and build commands per run. Many more than the number of gates means the full suite runs after every edit.
- **report lines p90**: length of the agents' final reports. **Replies to you**: words in the main session's replies.
- **code lines/run, test lines/run**: median lines added/removed per run through Edit, MultiEdit and Write; docs are left out. A whole-file overwrite of a file the run had not written counts every line as added (the count is shown below the table). Lines written through the shell are not counted.

## Steps

1. Run the summary. For a change to the factory, run it with `--json` before and again after enough runs, and compare the same fields.
2. Report the three largest costs in one line each, most minutes first. Each stuck command is a finding for `/orchestra:retro`.

Numbers come from wall-clock timestamps on one machine; compare a project with itself, not with another project.
