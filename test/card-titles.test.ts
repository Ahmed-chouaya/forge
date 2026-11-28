import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callTitle, changeLines, helperBody, looserLines, proposalTitle, refusalText } from '../web/src/ui/cardTitles.ts';

test('refused helper and proposal calls get real titles', () => {
  assert.equal(callTitle('delegate Systms', false), 'Start a read-only helper in Systms');
  assert.equal(callTitle('propose /api/repos/Systms/config', false), 'Propose a change to the config of Systms');
  assert.equal(callTitle('task_cancel', false), 'Stop a helper');
});

test('refusals say what happened and what to do', () => {
  assert.equal(refusalText('writes need a turn the owner started'), 'Not done: the orchestrator can only act in a reply to your own message. Ask it again.');
  assert.equal(refusalText('delegating needs a turn the owner started'), 'Not done: the orchestrator can only act in a reply to your own message. Ask it again.');
  assert.equal(refusalText('403: PUT /api/settings is owner-only: propose the change instead, or ask the owner'), 'This is yours to change: use Settings, or ask it to propose it.');
  assert.equal(refusalText('refused: 3 delegates already running in this thread'), 'Not started: 3 helpers are already running in this chat. Ask again when one is done.');
  assert.equal(refusalText('something new'), 'Not done.');
});

test('proposed changes read in plain words', () => {
  const lint = { name: 'lint', command: 'true', format: 'exit' };
  assert.deepEqual(changeLines('checks', [], [lint]), ['Add a check named lint that runs `true`']);
  assert.deepEqual(changeLines('checks', [lint], []), ['Remove the check named lint']);
  assert.deepEqual(changeLines('checks', [lint], [{ ...lint, command: 'npm run lint' }]), ['Make the check lint run `npm run lint`']);
  assert.deepEqual(changeLines('verifiers', [], [{ name: 'ui', kind: 'browser' }]), ['Add a browser verifier named ui']);
  assert.deepEqual(changeLines('ratchet', true, false), ['Turn off the ratchet']);
  assert.deepEqual(changeLines('method', { gate: true, sparks: false }, { gate: false, sparks: true }), ['Turn off the merge gate', 'Turn on sparks']);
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
  assert.equal(proposalTitle('/api/settings', ['allowUnfenced']), 'Change the allowUnfenced in App settings');
});
