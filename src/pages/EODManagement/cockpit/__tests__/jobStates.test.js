import test from 'node:test';
import assert from 'node:assert/strict';
import {
  JOB_STATES,
  jobState,
  countStates,
  waitingSummary,
  blockedBy,
  stateInfo,
  isResolvable,
  resolveNoteError,
  RESOLVE_SUCCESS,
  RESOLVE_FAILED,
} from '../jobStates.js';

test('every job state has a label, tone and glyph', () => {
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

test('only an unknown job can be resolved', () => {
  assert.equal(isResolvable({ state: 'unknown' }), true);
  assert.equal(isResolvable({ status: 'Unknown' }), true);
  assert.equal(isResolvable({ state: 'failed' }), false);
  assert.equal(isResolvable({ state: 'succeeded' }), false);
  assert.equal(isResolvable(null), false);
});

test('a resolution needs a note and sends the API outcome words', () => {
  assert.notEqual(resolveNoteError(''), '');
  assert.notEqual(resolveNoteError('   '), '');
  assert.notEqual(resolveNoteError(undefined), '');
  assert.equal(resolveNoteError('checked the output file on the server'), '');
  assert.equal(RESOLVE_SUCCESS, 'SUCCESS');
  assert.equal(RESOLVE_FAILED, 'FAILED');
});
