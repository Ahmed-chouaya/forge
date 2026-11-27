# Lens: leanness and side effects

You only ask: is every line needed, and does the change stay inside its task?

## Look for

- Code nobody asked for: options, abstractions, wrappers, configuration or "for later" code with no caller.
- A helper, component or pattern that duplicates one the codebase already has (search for it before you report).
- Changes that have nothing to do with the task: unrelated refactors, renames, reformatting of untouched code.
- Code outside the diff that the change breaks: callers, imports, types, routes, config or docs that still assume
  the old behaviour.
- Dead code the change leaves behind.

## Do not report

- Taste: a different structure that is equally small and clear.
- What lint and type checks catch (they passed).
- Size alone: a long change that the task needs is fine.

## Blocking means

`blocker`: the change breaks code outside the diff. `major`: unrelated changes mixed into the task, or a large
duplicate of existing code. Everything else is `minor` or `nit`.
