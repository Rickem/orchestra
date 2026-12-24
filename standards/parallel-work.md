# Parallel work and Git safety

Run independent tasks in parallel by default; a sprint's parallel group starts together. Tasks are independent only with no shared files, no dependency between them, shared interfaces agreed first.

## Rules

- Each task lists the files or modules it owns. Two running tasks never own the same file.
- Define shared interfaces (types, API contracts, schemas) in their own task and finish it first.
- **Adding a file.** A task that needs a file outside its `files` list (a caller, test, fixture, config or translation the change must reach) adds it to the list without asking, unless it is a protected path, a dependency manifest, a token or theme file, or listed by another task that is `in-progress`, `implemented-unverified` or `in-review`. Search the task files, and in a worktree also use the list from the dispatching session, since task files there can be out of date. Name each added file in the report. Behaviour beyond the task is still out of scope, and the rule on changing existing tests (`/orchestra:testing`) still holds.
- One branch or worktree per concurrent task. Use `superpowers:using-git-worktrees` when available. Keep worktrees in a git-ignored folder or outside the repository.
- Integrate through a reviewed diff. Rerun the test gate on the integrated branch, not only on each branch.
- Resolve conflicts deliberately. Never discard another agent's work to make a merge easier.
- Keep commits focused: one task, one purpose.
- Do not push, merge or delete branches without the user's approval.

## Choosing a mechanism

| Mechanism | Use when | Notes |
|---|---|---|
| Subagents (default) | Bounded tasks that report back | Use `isolation: worktree` for writers |
| Separate sessions | Long tasks the user wants to watch or steer | Each appears in the app sidebar |
| Agent Teams | Agents must talk to each other, and the installed Claude Code supports it | Optional; orchestra never depends on it |

## Cost and limits

- Each parallel agent spends its own tokens; three agents cost roughly three times one.
- Parallelism does not help tasks that share files; it creates merge work.
- Cap concurrent writers at the number of truly independent tasks, usually two to four.
