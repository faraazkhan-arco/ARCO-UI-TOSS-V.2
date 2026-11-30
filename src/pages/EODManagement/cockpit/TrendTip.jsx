import { formatClockTime } from '../scheduler/schedulerModel';

const clock = (ms) => formatClockTime(new Date(ms).toISOString());

/** A small tooltip for the Overview charts: an optional title and one line per entry ({ tone, label, value }). */
export function ChartTip({ title = '', rows, x, y, width }) {
  const flip = x > width * 0.6;
  return (
    <div className={`cr-trend-tip${flip ? ' is-left' : ''}`} style={{ left: x, top: y }} role="tooltip">
      {title ? <div className="cr-trend-tip-time">{title}</div> : null}
      {rows.map((r) => (
        <div className="cr-trend-tip-row" key={r.label}>
          <i className={`cr-leg-dot ${r.tone}`} aria-hidden="true" />
          {r.label} <b>{r.value}</b>
        </div>
      ))}
    </div>
  );
}

const KINDS = {
  success: ['done', 'Completed'],
  failed: ['failed', 'Failed'],
  running: ['running', 'Running'],
};

/** The tooltip of one segment of a bar of the Job Status Trend chart: the time window and that segment's status only. */
export function TrendTip({ bucket, kind, x, y, width }) {
  const [tone, label] = KINDS[kind] || KINDS.success;
  return (
    <ChartTip
      title={`${clock(bucket.from)} – ${clock(bucket.to)}`}
      rows={[{ tone, label, value: bucket[kind] || 0 }]}
      x={x}
      y={y}
      width={width}
    />
  );
}
