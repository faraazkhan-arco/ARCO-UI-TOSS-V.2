const SEGMENTS = [
  ['done', 'Completed', 'done'],
  ['failed', 'Failed', 'failed'],
  ['running', 'Running', 'running'],
  ['on_hold', 'On hold', 'hold'],
  ['waiting', 'Waiting', 'waiting'],
  ['skipped', 'Skipped', 'skipped'],
];

/** How the jobs of the run are spread over the statuses: one stacked bar and a legend with the counts (same numbers as the cards above). */
export function StatusDistribution({ counts }) {
  const total = SEGMENTS.reduce((sum, [key]) => sum + (counts?.[key] || 0), 0);
  if (!total) return null;
  return (
    <div className="cr-rs-dist" role="group" aria-label="Job status distribution">
      <div className="cr-rs-dist-bar">
        {SEGMENTS.filter(([key]) => counts[key] > 0).map(([key, label, tone]) => (
          <span key={key} className={`cr-rs-seg ${tone}`} style={{ flex: counts[key] }} title={`${label}: ${counts[key]}`} />
        ))}
      </div>
      <div className="cr-rs-dist-legend">
        {SEGMENTS.filter(([key]) => counts[key] > 0).map(([key, label, tone]) => (
          <span key={key} className="cr-rs-dist-item">
            <i className={`cr-rs-dot ${tone}`} aria-hidden="true" />
            {label} <b>{Math.round((counts[key] / total) * 100)}%</b>
            <span className="cr-rs-dist-n">({counts[key]})</span>
          </span>
        ))}
      </div>
    </div>
  );
}
