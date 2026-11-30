import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ASAP,
  RELATIVE,
  buildNprStartAt,
  dayOffsetLabel,
  defaultNprStart,
  formatPlanned,
  normalizePreview,
  offsetOf,
  plannedWindow,
  previewBody,
  nowLocalValue,
  allowedHours,
  allowedMinutes,
  snapNprStart,
  timingError,
  zoneText,
  timingBody,
  todayIn,
  timingLabel,
  timingText,
} from '../runWizardModel.js';

test('offset is read from the workflow "now"', () => {
  assert.equal(offsetOf('2026-11-27T08:14:03+03:00'), '+03:00');
  assert.equal(offsetOf('2026-11-27T08:14:03Z'), '+00:00');
  assert.equal(offsetOf('2026-11-27T08:14:03'), '');
  assert.equal(offsetOf(null), '');
});

test('today and default NPR start follow the workflow zone wall clock', () => {
  assert.equal(todayIn('2026-11-27T08:14:03+03:00'), '2026-11-27');
  assert.equal(defaultNprStart('2026-11-27T08:14:03+03:00'), '2026-11-27T09:00');
  assert.equal(defaultNprStart('2026-11-30T23:40:00+03:00'), '2026-12-01T00:00');
  assert.match(defaultNprStart(null), /^\d{4}-\d{2}-\d{2}T\d{2}:00$/);
});

test('NPR start is sent as an ISO date-time with the workflow offset', () => {
  assert.equal(buildNprStartAt('2026-11-27T09:00', '+03:00'), '2026-11-27T09:00:00+03:00');
  assert.equal(buildNprStartAt('2026-11-27T09:00', ''), '2026-11-27T09:00:00');
  assert.equal(buildNprStartAt('', '+03:00'), null);
});

test('ASAP body has no npr_start_at; RELATIVE carries it', () => {
  const base = { businessDate: '2026-11-27', nprStart: '2026-11-27T09:00', offset: '+03:00' };
  assert.deepEqual(timingBody({ ...base, mode: ASAP }), {
    timing_mode: 'ASAP',
    business_date: '2026-11-27',
  });
  assert.deepEqual(timingBody({ ...base, mode: RELATIVE }), {
    timing_mode: 'RELATIVE',
    business_date: '2026-11-27',
    npr_start_at: '2026-11-27T09:00:00+03:00',
  });
  assert.deepEqual(previewBody({ timing_mode: 'ASAP' }, ['FOLDER_A']), {
    timing_mode: 'ASAP',
    folders: ['FOLDER_A'],
  });
  assert.deepEqual(previewBody({ timing_mode: 'ASAP' }, undefined), { timing_mode: 'ASAP' });
});

test('timing needs a business date, and Relative needs an NPR start', () => {
  assert.match(timingError({ businessDate: '', mode: ASAP }), /business date/);
  assert.equal(timingError({ businessDate: '2026-11-27', mode: ASAP, nprStart: '' }), '');
  assert.match(
    timingError({ businessDate: '2026-11-27', mode: RELATIVE, nprStart: '' }),
    /NPR start/,
  );
  assert.equal(
    timingError({ businessDate: '2026-11-27', mode: RELATIVE, nprStart: '2026-11-27T09:00' }),
    '',
  );
});

test('NPR start cannot be in the past (workflow zone clock)', () => {
  const at = Date.UTC(2026, 10, 26, 17, 5); // 17:05 UTC = 20:05 at +03:00
  assert.equal(nowLocalValue('+03:00', at), '2026-11-26T20:05');
  assert.equal(nowLocalValue('-05:00', at), '2026-11-26T12:05');
  assert.match(nowLocalValue('', at), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  const base = { businessDate: '2026-11-26', mode: RELATIVE, minStart: '2026-11-26T20:05' };
  assert.match(timingError({ ...base, nprStart: '2026-11-26T19:00' }), /past/);
  assert.equal(timingError({ ...base, nprStart: '2026-11-26T21:00' }), '');
  assert.equal(timingError({ ...base, mode: ASAP, nprStart: '2026-11-26T19:00' }), '');
});

test('the NPR picker offers only present and future hours and minutes', () => {
  const now = '2026-11-26T20:07';
  assert.deepEqual(allowedHours('2026-11-26', now), [20, 21, 22, 23]);
  assert.deepEqual(allowedMinutes('2026-11-26', 20, now), [10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
  assert.equal(allowedMinutes('2026-11-26', 21, now).length, 12);
  assert.equal(allowedHours('2026-11-27', now).length, 24);
  assert.deepEqual(allowedHours('2026-11-25', now), []);
  // 20:57: no slot left in hour 20
  assert.deepEqual(allowedHours('2026-11-26', '2026-11-26T20:57'), [21, 22, 23]);
});

test('a past or off-grid NPR start snaps to the first allowed slot', () => {
  const now = '2026-11-26T20:07';
  assert.equal(snapNprStart('2026-11-26T06:00', now), '2026-11-26T20:10');
  assert.equal(snapNprStart('2026-11-26T22:30', now), '2026-11-26T22:30');
  assert.equal(snapNprStart('2026-11-25T22:30', now), '2026-11-26T20:10');
  assert.equal(snapNprStart('2026-11-27T06:00', now), '2026-11-27T06:00');
  assert.equal(snapNprStart('2026-11-26T23:58', '2026-11-26T23:58'), '2026-11-27T00:00');
});

test('the workflow time zone is named for the operator', () => {
  assert.equal(zoneText('Asia/Riyadh', '+03:00'), 'Asia/Riyadh (UTC+03:00)');
  assert.equal(zoneText("this PC's local time", '+05:30'), "the server's local time (UTC+05:30)");
  assert.equal(zoneText('', ''), 'the workflow time zone');
});

test('preview rows, day offsets and planned window', () => {
  const { rows, warnings } = normalizePreview({
    jobs: [
      {
        job: 'A',
        folder: 'F',
        original_time: '22:00',
        planned_start: '2026-11-27T09:00:00+03:00',
        day_offset: 0,
        not_ordered: null,
      },
      {
        job: 'B',
        folder: 'F',
        original_time: '01:30',
        planned_start: '2026-11-27T12:30:00+03:00',
        day_offset: 1,
        not_ordered: null,
      },
      {
        job: 'C',
        folder: 'F',
        original_time: null,
        planned_start: null,
        day_offset: null,
        not_ordered: 'not scheduled today',
      },
    ],
    warnings: ['npr_start_at is in the past (run-now would refuse this start)'],
  });
  assert.equal(rows.length, 3);
  assert.equal(rows[2].notOrdered, 'not scheduled today');
  assert.equal(warnings.length, 1);
  assert.deepEqual(plannedWindow(rows), {
    first: '2026-11-27T09:00:00+03:00',
    last: '2026-11-27T12:30:00+03:00',
  });
  assert.equal(plannedWindow([{ plannedStart: null }]), null);
  assert.equal(dayOffsetLabel(0), 'Same day');
  assert.equal(dayOffsetLabel(1), '+1 (after midnight)');
  assert.equal(dayOffsetLabel(2), '+2 days');
  assert.equal(formatPlanned('2026-11-27T09:00:00+03:00'), '2026-11-27 09:00');
  assert.equal(formatPlanned(null), '—');
  assert.deepEqual(normalizePreview(null), { rows: [], warnings: [] });
});

test('timing mode label for the run header and drawer', () => {
  assert.equal(timingLabel('ASAP'), 'ASAP');
  assert.equal(timingLabel('relative'), 'Relative');
  assert.equal(timingLabel(''), '');
  assert.equal(timingLabel(null), '');
  assert.equal(timingText({ timing_mode: 'ASAP' }), 'ASAP');
  assert.equal(
    timingText({ timing_mode: 'RELATIVE', npr_start_at: '2026-11-27T22:00:00+03:00' }),
    'Relative · NPR start 2026-11-27 22:00',
  );
  assert.equal(timingText({ timing_mode: 'RELATIVE' }), 'Relative');
  assert.equal(timingText({}), '—');
  assert.equal(timingText(null), '—');
});
