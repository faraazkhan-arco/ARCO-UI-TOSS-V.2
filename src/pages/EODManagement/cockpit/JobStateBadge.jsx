import { Ban, CheckCircle2, CircleDashed, HelpCircle, Hourglass, Loader2, SkipForward, XCircle } from 'lucide-react';
import { jobState, stateInfo, waitingSummary } from './jobStates';

const ICONS = {
  planned: CircleDashed,
  waiting: Hourglass,
  running: Loader2,
  succeeded: CheckCircle2,
  failed: XCircle,
  unknown: HelpCircle,
  cancelled: Ban,
  skipped: SkipForward,
};

/** The glyph of a state key alone (filter chips); null for an unknown key. */
export function JobStateIcon({ state, size = 12 }) {
  const Icon = ICONS[state];
  return Icon ? <Icon size={size} aria-hidden="true" /> : null;
}

/**
 * A job's state as colour + glyph + word (never colour alone). Falls back to the raw status text when the row has no known state.
 * `size` is 'sm' (tables, drawer) or 'xs' (flow nodes).
 */
export function JobStateBadge({ job, size = 'sm', className = '' }) {
  const key = jobState(job);
  const info = stateInfo(key);
  if (!info) {
    const raw = job?.status;
    return raw ? <span className={`cr-job-state is-${size} state-none ${className}`}>{raw}</span> : null;
  }
  const Icon = ICONS[key];
  const why = waitingSummary(job);
  const title = why ? `${info.label}: ${why}` : `${info.label}: ${info.hint}`;
  return (
    <span className={`cr-job-state is-${size} state-${key} ${className}`} title={title} data-state={key}>
      <Icon size={size === 'xs' ? 10 : 12} aria-hidden="true" className={key === 'running' ? 'cr-job-state-spin' : undefined} />
      {info.label}
    </span>
  );
}

export default JobStateBadge;
