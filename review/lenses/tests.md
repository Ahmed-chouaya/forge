# Lens: tests

You only ask: would the tests catch it if this change were wrong?

## Look for

- New logic with branches, loops, parsing, money, security or data handling and no test that exercises it.
- A test that passes without proving its acceptance criterion: it checks the wrong thing, only the happy path, or
  only that no error was thrown.
- Tests that were weakened: assertions removed or loosened, cases deleted, tests skipped or marked to be ignored,
  expected values changed to match a bug.
- Test files deleted or emptied.
- Tests that depend on time, order, the network or a real paid service and will fail at random.

## Do not report

- Trivial code without a test (a rename, a copy change, a one-line obvious call).
- Coverage numbers for their own sake, test style, or naming.
- What the checks already catch: they ran and passed.

## Blocking means

`blocker`: a test was weakened or deleted to make the change pass, or an acceptance criterion has no test or
check that would catch its failure. `major`: risky new logic with no test. Everything else is `minor` or `nit`.
