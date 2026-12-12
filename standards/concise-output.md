# Concise output

Applies to every report, review comment, task note, commit message and code comment produced under orchestra.

## Reports

Every report to the user, from an agent or the main session, has this shape. Leave out a marker line that has nothing in it; always keep `Not checked`.

```
🔴 Urgent: <what blocks progress now, and the one action that unblocks it>
🟡 Needs you: <a decision, an approval, or a risk you should know>
🟢 Done: <the result, with the path or ID that holds the evidence>
Not checked: <what was not run or not verified, and why> | nothing
```

- **🔴 Urgent** blocks the next step now: a failing gate, an open Critical or High finding, a blocked task, an approval the work is waiting on.
- **🟡 Needs you** does not block yet: a Medium finding, an open question, a choice between options, something unverified.
- **🟢 Done** is finished with evidence. One line, however much was done.
- The marker always comes with its word, never alone. One item per line, most urgent first. Several items of one kind: one line each, same marker.
- About 80 words, 8 lines at most, unless the reader asked for detail. Evidence (commands, logs, criteria tables) goes in the task file or review log, linked by path.
- No preamble, no recap of the request, no headings, no closing summary.
- When an agent's report arrives in this shape, pass it on as it is; do not summarise it again.

## Findings and review comments

One line each, in this shape:

`[Severity] path:line — problem. Fix: action.`

No praise, no restating the code, no "consider maybe".

## Code comments

- Write a comment only for a non-obvious *why* (constraint, trade-off, workaround with a link).
- Never narrate what the code does or record change history in comments.
- A deliberate shortcut with a known limit gets one comment in the language's syntax: `shortcut: <the limit>, <when to upgrade>`, for example `// shortcut: in-memory, fine for one process; move to Redis when a second instance runs`. Reviews treat it as a decision (`severity.md`); `/orchestra:project-handover` collects these comments into its known issues. The form adapts ponytail 5.3.3 (MIT, github.com/DietrichGebert/ponytail).

## Commit messages

Subject of 72 characters or fewer in the imperative; a body only when the reason is not obvious from the diff.

## Questions to the user

Put every decision a step needs in one ask before the step starts, one question per decision, your recommended option first. Do not ask what the requirements, ADRs or design already decide.
