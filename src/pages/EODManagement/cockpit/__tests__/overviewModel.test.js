import test from 'node:test';
import assert from 'node:assert/strict';
import { overviewBucket, overviewCounts, overviewFilters, overviewJobs, runOnlyJobs } from '../overviewModel.js';

const def = [
  { name: 'CHK_PREP', command: '/bin/mkdir -p /x', target: 'arco@h', predecessors: [] },
  { name: 'CHK_REPORT', command: '/bin/sh -c "x"', target: 'arco@h', predecessors: ['CHK_PREP'] },
  { name: 'NEW_JOB', command: 'asdf', target: 'arco@h', predecessors: [] },
];

const run = [
  { name: 'CHK_PREP', status: 'Done', state: 'succeeded' },
  { name: 'CHK_REPORT', status: 'Waiting', state: 'skipped', command: '' },
  { name: 'OLD_JOB', status: 'Done', state: 'succeeded' },
];

test('without a run the overview lists the workflow jobs as they are', () => {
  assert.deepEqual(overviewJobs(def, []), def);
  assert.deepEqual(overviewJobs(def, undefined), def);
  assert.deepEqual(overviewJobs(undefined, undefined), []);
});

test('with a run the overview lists every workflow job, like Flow, plus jobs only the run has', () => {
  const jobs = overviewJobs(def, run);
  assert.deepEqual(
    jobs.map((j) => j.name),
    ['CHK_PREP', 'CHK_REPORT', 'NEW_JOB', 'OLD_JOB'],
  );
  const byName = Object.fromEntries(jobs.map((j) => [j.name, j]));
  assert.equal(byName.CHK_PREP.state, 'succeeded');
  assert.equal(byName.CHK_PREP.in_run, true);
  assert.equal(byName.CHK_REPORT.command, '/bin/sh -c "x"');
  assert.deepEqual(byName.CHK_REPORT.predecessors, ['CHK_PREP']);
  assert.equal(byName.NEW_JOB.in_run, false);
  assert.equal(byName.NEW_JOB.status, 'Waiting');
  assert.equal(byName.OLD_JOB.in_run, true);
});

test('run jobs match workflow jobs whatever the case or spaces', () => {
  const jobs = overviewJobs([{ name: 'chk_prep ' }], [{ name: 'CHK_PREP', state: 'failed' }]);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].state, 'failed');
});

test('a job is counted by its state, so a skipped job is not counted as waiting', () => {
  assert.equal(overviewBucket({ status: 'Waiting', state: 'skipped' }), 'SKIPPED');
  assert.equal(overviewBucket({ status: 'Unknown', state: 'unknown' }), 'UNKNOWN');
  assert.equal(overviewBucket({ status: 'Killed' }), 'CANCELLED');
  assert.equal(overviewBucket({ status: 'Done' }), 'DONE');
  assert.equal(overviewBucket({ status: 'On hold' }), 'HOLD');
  assert.equal(overviewBucket({ status: 'Waiting', state: '' }), 'WAITING');
  assert.equal(overviewBucket({}), 'WAITING');
});

test('counts add up to the total and match the filter chips', () => {
  const jobs = overviewJobs(def, run);
  const c = overviewCounts(jobs);
  assert.equal(c.total, 4);
  assert.equal(c.done, 2);
  assert.equal(c.skipped, 1);
  assert.equal(c.waiting, 1);
  const chips = overviewFilters(c);
  assert.equal(chips.find((f) => f.id === 'ALL').count, 4);
  assert.equal(
    chips.filter((f) => f.id !== 'ALL').reduce((n, f) => n + f.count, 0),
    c.total,
  );
  assert.ok(chips.some((f) => f.id === 'SKIPPED'));
  assert.ok(!chips.some((f) => f.id === 'UNKNOWN'));
});

test('run progress counts only the jobs that were part of the run', () => {
  const jobs = overviewJobs(def, run);
  assert.deepEqual(
    runOnlyJobs(jobs).map((j) => j.name),
    ['CHK_PREP', 'CHK_REPORT', 'OLD_JOB'],
  );
  assert.deepEqual(runOnlyJobs(def), def);
});
