import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callTitle, changeLines, groupRefusals, helperBody, looserLines, proposalTitle, refusalText } from '../web/src/ui/cardTitles.ts';

test('refused helper and proposal calls get real titles', () => {
  assert.equal(callTitle('delegate Systms', false), 'Start a read-only helper in Systms');
  assert.equal(callTitle('propose /api/repos/Systms/config', false), 'Propose a change to the config of Systms');
  assert.equal(callTitle('task_cancel', false), 'Stop a helper');
});

test('refusals say what happened and what to do', () => {
  assert.equal(refusalText('writes need a turn the owner started'), 'Not done: the chief of staff can only act in a reply to your own message. Ask it again.');
  assert.equal(refusalText('delegating needs a turn the owner started'), 'Not done: the chief of staff can only act in a reply to your own message. Ask it again.');
  assert.equal(refusalText('403: PUT /api/settings is owner-only: propose the change instead, or ask the owner'), 'This is yours to change: use Settings, or ask it to propose it.');
  assert.equal(refusalText('refused: 3 delegates already running in this thread'), 'Not started: 3 helpers are already running in this chat. Ask again when one is done.');
  assert.equal(refusalText('409: the owner stopped everything'), 'Everything is stopped: press Start again first.');
  assert.equal(refusalText('more than one registered repository is called app'), 'Not done: more than one project is called app, so forge cannot tell which. Rename one of the folders, then ask again.');
  assert.equal(refusalText('no registered repository is called nope'), "Not done: it named a project forge does not know. Ask again with the project's folder name.");
  assert.equal(refusalText('409: this proposal was already decided'), 'Already decided: Apply or Decline was pressed first. Nothing to do.');
  assert.equal(refusalText('500: unknown task T9'), 'Not done: the board has no task T9. Ask it to read the board and try again.');
  assert.equal(refusalText('409: something else clashed'), "Not done: it clashes with the project's current state. Look at the project, then ask again.");
  assert.equal(refusalText('something new'), 'Not done: forge refused it, for the reason below. Ask again in other words, or do it yourself.');
});

test('identical refusals in one reply collapse into one card with a count', () => {
  const a = { title: 'Refused: POST /api/repos/x/team/chat', note: '409: the owner stopped everything' };
  const b = { title: 'Refused: delegate x', note: '409: the owner stopped everything' };
  assert.deepEqual(groupRefusals([a, b, { ...a }, { ...a }]).map((g) => [g.card.title, g.times]), [[a.title, 3], [b.title, 1]]);
});

test('proposed changes read in plain words', () => {
  const lint = { name: 'lint', command: 'true', format: 'exit' };
  assert.deepEqual(changeLines('checks', [], [lint]), ['Add a check named lint that runs `true`']);
  assert.deepEqual(changeLines('checks', [lint], []), ['Remove the check named lint']);
  assert.deepEqual(changeLines('checks', [lint], [{ ...lint, command: 'npm run lint' }]), ['Replace the check lint: it now runs `npm run lint` instead of `true`']);
  assert.deepEqual(changeLines('verifiers', [], [{ name: 'ui', kind: 'browser' }]), ['Add a browser verifier named ui']);
  assert.deepEqual(changeLines('ratchet', true, false), ['Turn off the ratchet']);
  assert.deepEqual(changeLines('method', { gate: true, sparks: false }, { gate: false, sparks: true }), ['Turn off the merge gate', 'Turn on spark review']);
  assert.deepEqual(changeLines('protect', ['a/**'], ['b/**']), ['Protect `b/**`', 'Stop protecting `a/**`']);
  assert.deepEqual(changeLines('brief', 'old', 'new'), ["Rewrite the team's brief"]);
  assert.deepEqual(changeLines('concurrency', 2, 4), ['Set concurrency to 4']);
  assert.deepEqual(changeLines('checks', [lint], [lint]), ['No change to the checks']);
});

test('what a proposal loosens is named before Apply', () => {
  const lint = { name: 'lint', command: 'true', format: 'exit' };
  assert.deepEqual(looserLines({ ratchet: false, sparks: true }, { ratchet: true, sparks: false }), ['Turn off the ratchet']);
  assert.deepEqual(looserLines({ checks: [] }, { checks: [lint] }), ['Remove the check named lint']);
  assert.deepEqual(looserLines({ method: { requireEvidence: false, protect: [] } }, { method: { requireEvidence: true, protect: ['src/**'] } }), ['Turn off required evidence', 'Stop protecting `src/**`']);
  assert.deepEqual(looserLines({ checks: [lint] }, { checks: [] }), []);
  assert.deepEqual(looserLines({ verifiers: [] }, { verifiers: [{ name: 'ui', kind: 'browser' }] }), ['Remove the verifier named ui']);
});

test('any change to an existing check, verifier, rules or browser option asks first', () => {
  const tests = { name: 'tests', command: 'npm test', format: 'exit' };
  assert.deepEqual(looserLines({ checks: [{ ...tests, command: 'true' }] }, { checks: [tests] }), ['Replace the check tests: it now runs `true` instead of `npm test`']);
  assert.deepEqual(looserLines({ checks: [{ ...tests, ratchet: false }] }, { checks: [{ ...tests, ratchet: true }] }), ['Change the check tests: ratchet is now `false` (was `true`)']);
  assert.deepEqual(looserLines({ verifiers: [{ name: 'ui', kind: 'command', command: 'true' }] }, { verifiers: [{ name: 'ui', kind: 'browser' }] }), ['Replace the verifier ui: it now runs `true` instead of the browser check', 'Change the verifier ui: kind is now `command` (was `browser`)']);
  assert.deepEqual(looserLines({ verifiers: [{ name: 'fmt', kind: 'command', command: 'true' }] }, { verifiers: [{ name: 'fmt', kind: 'command', command: 'npm run fmt' }] }), ['Replace the verifier fmt: it now runs `true` instead of `npm run fmt`']);
  assert.deepEqual(looserLines({ rules: { 'no-console': 'off' } }, { rules: { 'no-console': 'error', max: 3 } }), ['Change the rules option no-console to `off`', 'Remove the rules option max']);
  assert.deepEqual(looserLines({ browser: { ignoreConsole: ['.*'] } }, {}), ['Change the browser setting ignoreConsole to `[".*"]`']);
  // Spark review off asks, as it does in Settings; turning a switch on, adding a check, or the team's settings do not.
  assert.deepEqual(looserLines({ sparks: false }, { sparks: true }), ['Turn off spark review']);
  assert.deepEqual(looserLines({ sparks: true, checks: [tests, { ...tests, name: 'lint' }], concurrency: 4 }, { sparks: false, checks: [tests], concurrency: 2 }), []);
});

test('a helper message drops the heading its card already shows', () => {
  assert.equal(helperBody('Helper: README (done):\n\nIt says hi.'), 'It says hi.');
  assert.equal(helperBody('No heading here'), 'No heading here');
});

test('forge_api calls read in plain words, the raw call when unknown', () => {
  assert.equal(callTitle('POST /api/repos/Systms/team/tasks/T1 retry', true), 'Retried T1 in Systms');
  assert.equal(callTitle('POST /api/repos/Systms/team/tasks/T1 retry', false), 'Retry T1 in Systms');
  assert.equal(callTitle('POST /api/repos/Systms/team/chat', true), 'Messaged the Systms lead');
  assert.equal(callTitle('PUT /api/repos/Systms/team running=false', true), 'Paused the Systms team');
  assert.equal(callTitle('PUT /api/repos/0/team running=true', false), 'Start the repository 0 team');
  assert.equal(callTitle('POST /api/repos/Systms/backlog', true), 'Added an idea to Systms');
  assert.equal(callTitle('POST /api/repos/Systms/jobs check', true), 'Ran checks in Systms');
  assert.equal(callTitle('POST /api/jobs/12/cancel', true), 'POST /api/jobs/12/cancel');
  assert.equal(callTitle('delegate', false), 'Start a read-only helper');
});

test('proposals name the patched keys and the repository', () => {
  assert.equal(proposalTitle('/api/repos/Systms/config', ['checks']), 'Change the checks of Systms');
  assert.equal(proposalTitle('/api/repos/Systms/team', ['brief', 'models']), 'Change the brief and models of Systms');
});

test("the chief of staff's creations read in plain words", () => {
  assert.equal(callTitle('POST /api/projects habit-tracker', true), 'Created the project habit-tracker');
  assert.equal(callTitle('POST /api/repos', false), 'Register a repository');
  assert.equal(callTitle('POST /api/repos/Systms/team', true), 'Started a team on Systms');
  assert.equal(callTitle('POST /api/repos/Systms/schedules lead Docs check', true), 'Added the routine Docs check in Systms');
  assert.equal(callTitle('POST /api/repos/Systms/schedules agent Docs check', false), 'Add the routine Docs check in Systms');
  assert.equal(callTitle('PUT /api/schedules/s17 lead Docs weekly in Systms', true), 'Changed the routine Docs weekly in Systms');
  assert.equal(callTitle('DELETE /api/schedules/s17 Docs check in Systms', true), 'Removed the routine Docs check in Systms');
  assert.equal(proposalTitle('/api/company', ['departments']), 'Change the departments');
});

test('department changes read in plain words and only more power asks first', () => {
  const docs = { id: 'docs', name: 'Docs', purpose: 'p', enabled: true, repos: 'all', model: '', permission: 'plan' };
  const product = { id: 'product', name: 'Product and research', purpose: 'p', enabled: true, repos: 'all', model: '', permission: 'research' };
  assert.deepEqual(changeLines('departments', [product], [product, docs]), ['Add the department Docs: plan, all projects, default model']);
  assert.deepEqual(changeLines('departments', [product, docs], [product]), ['Remove the department Docs']);
  assert.deepEqual(changeLines('departments', [product], [{ ...product, permission: 'plan', enabled: false }]), ['Change the department Product and research: permission to plan, switch off']);
  assert.deepEqual(looserLines({ departments: [product, docs] }, { departments: [product] }), ['Add the department Docs with permission plan (its routines may message leads)']);
  assert.deepEqual(looserLines({ departments: [{ ...product, permission: 'plan' }] }, { departments: [product] }), ['Change the department Product and research: permission to plan (its routines may message leads)']);
  assert.deepEqual(looserLines({ departments: [product] }, { departments: [product, docs] }), [], 'removing loosens nothing');
  assert.deepEqual(looserLines({ departments: [{ ...docs, enabled: false, name: 'Documentation', permission: 'research' }] }, { departments: [docs] }), [], 'off, renamed, lowered');
});

test("the chief's refusals say what to do", () => {
  assert.equal(refusalText('403: sponsypal is on your never-ship list'), 'Not done: that repository is on your never-ship list. Change the list in App settings if you really mean it.');
  assert.equal(refusalText('403: the limit of 2 new projects in 24 hours is reached'), 'Not done: the chief may create 2 new projects in 24 hours, and that is reached. Raise it in App settings, or wait.');
  assert.equal(refusalText("403: the routine 'Nightly check' was made by the owner: ask the owner"), 'Not done: that routine is yours. The chief changes only routines it made.');
  assert.equal(refusalText('403: the department Docs is off'), 'Not done: that department is off. Switch it on on its page first.');
  assert.equal(refusalText('400: the intake queue of Systms is full; try again later'), 'Not done: the lead already has 10 outside texts to plan. Try again later.');
  assert.match(refusalText('propose takes /api/repos/<name>/config, …/method, …/features, …/team, or /api/company (departments)'), /departments can be proposed/);
});
