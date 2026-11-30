export const JOB_STATES = [
  { key: 'failed', label: 'Failed', tone: 'danger', icon: 'failed', hint: 'The last attempt ended with an error.' },
  { key: 'unknown', label: 'Unknown', tone: 'unknown', icon: 'unknown', hint: 'The outcome of the last attempt cannot be known; a person must resolve it.' },
  { key: 'running', label: 'Running', tone: 'info', icon: 'running', hint: 'Running on its target server now.' },
  { key: 'waiting', label: 'Waiting', tone: 'waiting', icon: 'waiting', hint: 'Ready to be picked up but held back; see why below.' },
  { key: 'planned', label: 'Planned', tone: 'neutral', icon: 'planned', hint: 'Part of the run; the engine has not looked at it yet.' },
  { key: 'succeeded', label: 'Succeeded', tone: 'success', icon: 'succeeded', hint: 'Finished successfully.' },
  { key: 'cancelled', label: 'Cancelled', tone: 'muted', icon: 'cancelled', hint: 'Stopped or never started because the run was cancelled.' },
  { key: 'skipped', label: 'Skipped', tone: 'muted', icon: 'skipped', hint: 'Not run because a job it needs did not succeed.' },
];

const BY_KEY = new Map(JOB_STATES.map((s) => [s.key, s]));

const LEGACY = {
  done: 'succeeded',
  success: 'succeeded',
  succeeded: 'succeeded',
  ok: 'succeeded',
  finished: 'succeeded',
  completed: 'succeeded',
  complete: 'succeeded',
  running: 'running',
  active: 'running',
  queued: 'waiting',
  submitted: 'waiting',
  'on hold': 'waiting',
  on_hold: 'waiting',
  hold: 'waiting',
  failed: 'failed',
  error: 'failed',
  notok: 'failed',
  timed_out: 'failed',
  unknown: 'unknown',
  killed: 'cancelled',
  cancelled: 'cancelled',
  aborted: 'cancelled',
  skipped: 'skipped',
  ignored: 'skipped',
  waiting: 'planned',
  pending: 'planned',
  planned: 'planned',
};

export function blockedBy(job) {
  const list = job?.blocked_by;
  return Array.isArray(list) ? list.filter(Boolean).map(String) : [];
}

export function waitingReason(job) {
  return String(job?.waiting_reason ?? '').trim();
}

export function jobState(job) {
  if (!job) return null;
  const given = String(job.state ?? '').trim().toLowerCase();
  if (BY_KEY.has(given)) return given;
  const word = String(job.status ?? '').trim().toLowerCase();
  const mapped = LEGACY[word];
  if (!mapped) return null;
  if (mapped === 'planned' && (waitingReason(job) || blockedBy(job).length)) return 'waiting';
  return mapped;
}

export function stateInfo(key) {
  return BY_KEY.get(key) || null;
}

export function countStates(jobs = []) {
  const out = Object.fromEntries(JOB_STATES.map((s) => [s.key, 0]));
  for (const j of jobs) {
    const k = jobState(j);
    if (k) out[k] += 1;
  }
  return out;
}

export function waitingSummary(job) {
  const reason = waitingReason(job);
  const blockers = blockedBy(job);
  const parts = [];
  if (reason) parts.push(reason);
  if (blockers.length) parts.push(`waits for ${blockers.join(', ')}`);
  return parts.join(' · ');
}

export const RESOLVE_SUCCESS = 'SUCCESS';
export const RESOLVE_FAILED = 'FAILED';

export function isResolvable(job) {
  return jobState(job) === 'unknown';
}

export function resolveNoteError(note) {
  return String(note ?? '').trim() ? '' : 'Add a note saying what you checked on the target server.';
}
