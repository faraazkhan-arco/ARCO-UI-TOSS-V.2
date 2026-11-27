import test from 'node:test';
import assert from 'node:assert/strict';
import { JOB_STATES, jobState, countStates, waitingSummary, blockedBy, stateInfo } from '../jobStates.js';

test('the 8 POC job states, each with a label, tone and glyph', () => {
  assert.deepEqual(
    JOB_STATES.map((s) => s.key).sort(),
    ['cancelled', 'failed', 'planned', 'running', 'skipped', 'succeeded', 'unknown', 'waiting'],
  );
  for (const s of JOB_STATES) {
    assert.ok(s.label && s.tone && s.icon && s.hint, s.key);
  }
});

test('the API state wins over the display status', () => {
  assert.equal(jobState({ state: 'unknown', status: 'Unknown' }), 'unknown');
  assert.equal(jobState({ state: 'cancelled', status: 'Killed' }), 'cancelled');
  assert.equal(jobState({ state: 'WAITING', status: 'Waiting' }), 'waiting');
  assert.equal(jobState({ state: 'planned', status: 'Waiting' }), 'planned');
});

test('rows without a state fall back to the cockpit status words', () => {
  assert.equal(jobState({ status: 'Done' }), 'succeeded');
  assert.equal(jobState({ status: 'Running' }), 'running');
  assert.equal(jobState({ status: 'Failed' }), 'failed');
  assert.equal(jobState({ status: 'Skipped' }), 'skipped');
  assert.equal(jobState({ status: 'Killed' }), 'cancelled');
  assert.equal(jobState({ status: 'On hold' }), 'waiting');
  assert.equal(jobState({ status: 'Waiting' }), 'planned');
  assert.equal(jobState({ status: 'Waiting', blocked_by: ['A'] }), 'waiting');
  assert.equal(jobState({ status: 'Waiting', waiting_reason: 'needs condition X' }), 'waiting');
  assert.equal(jobState({ status: 'Idle' }), null);
  assert.equal(jobState(null), null);
  assert.equal(stateInfo('nope'), null);
});

test('waiting summary joins the reason and the blocking jobs', () => {
  assert.equal(waitingSummary({ waiting_reason: 'needs condition X', blocked_by: ['A', 'B'] }), 'needs condition X · waits for A, B');
  assert.equal(waitingSummary({ blocked_by: ['A'] }), 'waits for A');
  assert.equal(waitingSummary({ waiting_reason: '  ' }), '');
  assert.deepEqual(blockedBy({ blocked_by: 'A' }), []);
});

test('counts every state, zero when none', () => {
  const c = countStates([{ state: 'running' }, { status: 'Done' }, { status: 'Done' }, { status: 'Idle' }]);
  assert.equal(c.running, 1);
  assert.equal(c.succeeded, 2);
  assert.equal(c.unknown, 0);
  assert.equal(Object.keys(c).length, 8);
});
