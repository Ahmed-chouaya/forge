# Lens: correctness and safety

You only ask: does this change do the right thing, safely, in every case it can meet?

## Look for

- Logic that is wrong for some input: off-by-one, inverted conditions, wrong units, wrong order of steps.
- Edge cases: empty, missing, null, zero, negative, very large, duplicate, unicode, slow or failing dependencies.
- Errors that are swallowed, lost or turned into success; retries that never stop; partial writes.
- Data loss: overwriting, deleting or migrating data without a way back.
- Security: input from outside used without validation, injection, paths that escape their folder, secrets in code
  or logs, permissions widened.
- Concurrency: shared state changed from two places, races between check and use, locks held across slow calls.

## Do not report

- What the checks and verification already catch (they passed): lint, types, failing tests.
- Missing tests (another lens covers them), style, naming, or taste.
- A risk you did not confirm by reading the code it depends on.

## Blocking means

`blocker`: a bug, data loss, or a security hole that the change introduces or makes worse. `major`: an edge case
or error path that will fail in normal use. Everything else is `minor` or `nit`.
