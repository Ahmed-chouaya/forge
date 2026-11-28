import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callTitle, proposalTitle } from '../web/src/ui/cardTitles.ts';

test('forge_api calls read in plain words, the raw call when unknown', () => {
  assert.equal(callTitle('POST /api/repos/Systms/team/tasks/T1 retry', true), 'Retried T1 in Systms');
  assert.equal(callTitle('POST /api/repos/Systms/team/tasks/T1 retry', false), 'Retry T1 in Systms');
  assert.equal(callTitle('POST /api/repos/Systms/team/chat', true), 'Messaged the Systms lead');
  assert.equal(callTitle('PUT /api/repos/Systms/team running=false', true), 'Paused the Systms team');
  assert.equal(callTitle('PUT /api/repos/0/team running=true', false), 'Start the repository 0 team');
  assert.equal(callTitle('POST /api/repos/Systms/backlog', true), 'Added an idea to Systms');
  assert.equal(callTitle('POST /api/repos/Systms/jobs check', true), 'Ran checks in Systms');
  assert.equal(callTitle('POST /api/jobs/12/cancel', true), 'POST /api/jobs/12/cancel');
  assert.equal(callTitle('delegate', false), 'delegate');
});

test('proposals name the patched keys and the repository', () => {
  assert.equal(proposalTitle('/api/repos/Systms/config', ['checks']), 'Change the checks of Systms');
  assert.equal(proposalTitle('/api/repos/Systms/team', ['brief', 'models']), 'Change the brief and models of Systms');
  assert.equal(proposalTitle('/api/settings', ['allowUnfenced']), 'Change the allowUnfenced in App settings');
});
