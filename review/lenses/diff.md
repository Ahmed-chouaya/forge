# Lens: the whole diff (one pass)

You review a small change in one pass. Cover four questions, in this order of importance.

## Look for

1. **Correctness and safety:** wrong logic, an edge case that breaks (empty, null, zero, very large, concurrent),
   an error that is swallowed or lost, data that can be destroyed or exposed, input from outside that is trusted
   without a check, a secret written to code or logs.
2. **Tests:** risky new logic with no test; a test that does not prove the acceptance criterion it claims; a test
   that was weakened, skipped or deleted.
3. **Leanness:** code nobody needs, a helper that duplicates one the codebase already has, changes that have
   nothing to do with the task.
4. **Breakage outside the diff:** a caller, import, type or config the change breaks without touching it.

## Do not report

- What the repository's checks and verification already catch (lint, types, formatting, failing tests): they passed.
- Taste, naming preferences, style, or a different way that is equally good.
- Guesses you did not check against the code.

## Blocking means

`blocker`: the change is wrong or unsafe as it stands (a bug, data loss, a security hole, an acceptance criterion
not met). `major`: a real problem that will hurt soon (missing test for risky logic, a weakened test, a break
outside the diff). Everything else is `minor` or `nit` and never blocks.
