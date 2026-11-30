import { jobState } from './jobStates.js';

const KEEP_FROM_DEFINITION = ['target', 'command', 'schedule', 'nodeid', 'sub_application', 'sub_app'];

const nameKey = (name) => String(name ?? '').trim().toUpperCase();

export function overviewJobs(definitionJobs, runJobs) {
  const def = Array.isArray(definitionJobs) ? definitionJobs : [];
  const run = Array.isArray(runJobs) ? runJobs : [];
  if (run.length === 0) return def;

  const runByKey = new Map();
  for (const rj of run) {
    if (!runByKey.has(nameKey(rj.name))) runByKey.set(nameKey(rj.name), rj);
  }

  const merged = def.map((dj) => {
    const rj = runByKey.get(nameKey(dj.name));
    if (!rj) return { ...dj, status: 'Waiting', state: '', in_run: false };
    const job = { ...dj, ...rj, in_run: true };
    for (const k of KEEP_FROM_DEFINITION) job[k] = rj[k] || dj[k];
    job.predecessors = rj.predecessors?.length ? rj.predecessors : dj.predecessors || [];
    return job;
  });

  const defKeys = new Set(def.map((dj) => nameKey(dj.name)));
  for (const rj of run) {
    if (!defKeys.has(nameKey(rj.name))) merged.push({ ...rj, in_run: true });
  }
  return merged;
}

export function overviewBucket(job) {
  const raw = String(job?.status ?? '').trim().toLowerCase();
  if (raw === 'on hold' || raw === 'on_hold' || raw === 'hold') return 'HOLD';
  switch (jobState(job)) {
    case 'succeeded':
      return 'DONE';
    case 'failed':
      return 'FAILED';
    case 'running':
      return 'RUNNING';
    case 'unknown':
      return 'UNKNOWN';
    case 'skipped':
      return 'SKIPPED';
    case 'cancelled':
      return 'CANCELLED';
    default:
      return 'WAITING';
  }
}

export function overviewCounts(jobs) {
  const out = { total: 0, done: 0, failed: 0, running: 0, on_hold: 0, waiting: 0, unknown: 0, skipped: 0, cancelled: 0 };
  const field = {
    DONE: 'done',
    FAILED: 'failed',
    RUNNING: 'running',
    HOLD: 'on_hold',
    WAITING: 'waiting',
    UNKNOWN: 'unknown',
    SKIPPED: 'skipped',
    CANCELLED: 'cancelled',
  };
  for (const j of Array.isArray(jobs) ? jobs : []) {
    out.total += 1;
    out[field[overviewBucket(j)]] += 1;
  }
  return out;
}

export function overviewFilters(counts) {
  const c = counts || {};
  const base = [
    { id: 'ALL', label: 'All', count: c.total || 0 },
    { id: 'DONE', label: 'Done', count: c.done || 0 },
    { id: 'FAILED', label: 'Failed', count: c.failed || 0 },
    { id: 'RUNNING', label: 'Running', count: c.running || 0 },
    { id: 'HOLD', label: 'On Hold', count: c.on_hold || 0 },
    { id: 'WAITING', label: 'Waiting', count: c.waiting || 0 },
  ];
  const extra = [
    { id: 'UNKNOWN', label: 'Unknown', count: c.unknown || 0 },
    { id: 'SKIPPED', label: 'Skipped', count: c.skipped || 0 },
    { id: 'CANCELLED', label: 'Cancelled', count: c.cancelled || 0 },
  ].filter((f) => f.count > 0);
  return [...base, ...extra];
}

export function runOnlyJobs(jobs) {
  return (Array.isArray(jobs) ? jobs : []).filter((j) => j.in_run !== false);
}
