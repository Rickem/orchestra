# Code smell baseline

Design checks the code reviewer applies to every diff, even when the project documents no standards. Each is a judgement call, reported as `potential`, never a hard violation. A documented project standard overrides the baseline, and anything a linter already enforces is skipped.

| Smell | Sign in the diff | Fix |
|---|---|---|
| Mysterious name | A name that does not say what the thing does or holds | Rename; if no honest name exists, the design is unclear |
| Duplicated code | The same logic shape in more than one hunk or file | Extract it and call it from both |
| Feature envy | A function using another module's data more than its own | Move it to the data it uses |
| Data clump | The same few values always passed together | Give them one type |
| Primitive obsession | A string or number standing in for a domain concept | Give the concept a small type |
| Repeated switch | The same branching on the same type in several places | One map or polymorphism, shared by both |
| Shotgun surgery | One change forcing scattered edits across many files | Gather what changes together into one module |
| Divergent change | One file edited for several unrelated reasons | Split it so each part changes for one reason |
| Speculative generality | Parameters, hooks or layers the task does not need | Delete them until a real need appears |
| Message chain | `a.b().c().d()` navigation the caller should not know | Hide the walk behind one function |
| Middle man | A module that only passes calls through | Call the real target directly |
| Refused bequest | A subtype that ignores most of what it inherits | Use composition instead |
| Reinvented helper | New code doing what a helper, component or pattern in the repository already does | Use the existing one; name its path |
| Hand-rolled standard library | New code for what the language's standard library or the platform already provides | Use the built-in |
| Dependency for a few lines | A new package where a few lines, the platform or an installed dependency would do | Drop it; write the lines or use what is installed |

From Fowler, *Refactoring*, chapter 3, as adapted in Matt Pocock's `code-review` skill (MIT, github.com/mattpocock/skills). The last three rows adapt ponytail 5.3.3 (MIT, github.com/DietrichGebert/ponytail).
