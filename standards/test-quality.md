# Test quality

A test earns its place when it fails on a real regression and survives a refactor that keeps behaviour. Applies when writing tests (implementer, `/orchestra:testing`) and when reviewing them (`/orchestra:code-review`).

## Rules

- **Behaviour through the public interface.** Call the module the way its callers do and assert on what they observe. A test that reaches past the interface (private functions, internal state, querying the database instead of reading back through the interface) is coupled to the implementation.
- **Independent expected values.** The expected value comes from the spec, a worked example or a known-good literal, never recomputed the way the code computes it. `expect(total(items)).toBe(items.reduce(...))` passes by construction.
- **Mock only at system boundaries**: third-party services, time, randomness, and the network. Your own modules run for real; prefer a local stand-in (test database, in-memory file system) to a mock.
- **One vertical slice at a time.** One failing test, the code that passes it, then the next. Writing every test first tests an imagined design.
- **Red first.** Each new test is seen failing for the expected reason before the code exists. A test that never failed proves nothing.
- **Named for the behaviour.** `rejects an expired coupon`, not `calls validateCoupon`.

## Review signals

A test is suspect when it breaks on a refactor with no behaviour change, asserts call counts or call order on internal collaborators, or has an expected value derived from the code under test. Report it as a finding with the rule it breaks.

Adapted from Matt Pocock's `tdd` skill (MIT, github.com/mattpocock/skills).
