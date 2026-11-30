const ENDED_STATES = ['finished', 'done', 'success', 'failed', 'cancelled', 'canceled', 'killed'];
const OK_STATES = ['finished', 'done', 'success'];

/**
 * What the Run Status card shows, from the job counts and the run: the progress, the caption of the ring, how the run went
 * (a separate message) and the slices of the ring. Shared by the Whole XML and the Workflow overview.
 * counts = { total, done, failed, running, skipped?, ... }
 */
export function runSummary({ counts, run, isReady }) {
  const total = counts.total || 0;
  const done = counts.done || 0;
  const failed = counts.failed || 0;
  const running = counts.running || 0;
  const skipped = (counts.skipped || 0) + (counts.cancelled || 0);
  // jobs that reached an end state: the ring counts these, so a run with a failed job still reaches 100%
  const processed = done + failed + skipped;
  const allProcessed = total > 0 && processed === total;
  const runState = String(run?.status || '').toLowerCase();
  const finishedOk = OK_STATES.includes(runState) || (total > 0 && done === total);
  const pct = total ? (finishedOk || allProcessed ? 100 : Math.min(99, Math.floor((processed / total) * 100))) : 0;
  const ended = !isReady && running === 0 && (allProcessed || ENDED_STATES.includes(runState));
  const label = isReady
    ? 'Ready'
    : !ended
      ? run?.status || 'Running'
      : ['cancelled', 'canceled'].includes(runState)
        ? 'Cancelled'
        : 'Completed';
  const pctOf = (n) => (total ? Math.round((n / total) * 100) : 0);
  const outcome =
    isReady || !total
      ? null
      : failed > 0
        ? {
            tone: 'failed',
            text: `${failed} of ${total} jobs failed (${pctOf(failed)}%)${skipped ? `, ${skipped} skipped` : ''}`,
          }
        : ended
          ? {
              tone: 'done',
              text: skipped ? `${done} succeeded, ${skipped} skipped` : `All ${done} jobs succeeded`,
            }
          : null;
  const slices =
    isReady || !total
      ? []
      : [
          ['done', 'Completed', done],
          ['failed', 'Failed', failed],
          ['skipped', 'Skipped', skipped],
          ['running', 'Running', running],
        ]
          .filter(([, , n]) => n > 0)
          .map(([key, name, n]) => ({ key, name, n, share: n / total, pct: pctOf(n) }));
  return { pct, label, ended, outcome, slices };
}
