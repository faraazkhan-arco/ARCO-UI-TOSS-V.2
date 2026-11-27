/**
 * The 8 POC job states (FR-19 subset) the API sends on every run job as `state`, with why a job is not running yet (`waiting_reason`)
 * and which jobs it still waits for (`blocked_by`). Older rows without `state` fall back to the cockpit's display status words.
 * Pure data, no React: the badge component and the tests both use it.
 */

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

// The cockpit's display words (and raw engine words) for rows that carry no `state` yet.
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

/** The blocking jobs of a row, always an array of names. */
export function blockedBy(job) {
  const list = job?.blocked_by;
  return Array.isArray(list) ? list.filter(Boolean).map(String) : [];
}

/** Why the job is waiting ('' when it is not). */
export function waitingReason(job) {
  return String(job?.waiting_reason ?? '').trim();
}

/** One of the 8 state keys, or null when the row has no run status at all (definition only, idle). */
export function jobState(job) {
  if (!job) return null;
  const given = String(job.state ?? '').trim().toLowerCase();
  if (BY_KEY.has(given)) return given;
  const word = String(job.status ?? '').trim().toLowerCase();
  const mapped = LEGACY[word];
  if (!mapped) return null;
  // A "Waiting" row the engine wrote a reason for, or that still waits for other jobs, is waiting; otherwise only planned.
  if (mapped === 'planned' && (waitingReason(job) || blockedBy(job).length)) return 'waiting';
  return mapped;
}

/** The display entry ({key, label, tone, icon, hint}) for a state key, or null. */
export function stateInfo(key) {
  return BY_KEY.get(key) || null;
}

/** Count of jobs per state key (all 8 keys present, 0 when none). */
export function countStates(jobs = []) {
  const out = Object.fromEntries(JOB_STATES.map((s) => [s.key, 0]));
  for (const j of jobs) {
    const k = jobState(j);
    if (k) out[k] += 1;
  }
  return out;
}

/** One line saying why a job is not running yet, or '' when it is not held back. */
export function waitingSummary(job) {
  const reason = waitingReason(job);
  const blockers = blockedBy(job);
  const parts = [];
  if (reason) parts.push(reason);
  if (blockers.length) parts.push(`waits for ${blockers.join(', ')}`);
  return parts.join(' · ');
}
