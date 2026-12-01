import { useRef, useState } from 'react';
import { niceTicks } from './rundashUtils';
import { ChartTip, TrendTip } from './TrendTip';

const W = 400;
const H = 175;
const P = { t: 10, r: 10, b: 22, l: 28 };
const IW = W - P.l - P.r;
const IH = H - P.t - P.b;

const SERIES = [
  { key: 'success', tone: 'done', label: 'Completed', cls: 'cr-bar-success' },
  { key: 'failed', tone: 'failed', label: 'Failed', cls: 'cr-bar-failed' },
  { key: 'running', tone: 'running', label: 'Running', cls: 'cr-bar-running' },
];

/**
 * Vertical bar graph for the Job Status Trend card.
 * Shows grouped time-bucket bars during/after a run, and a status-count bar graph while ready.
 */
export function JobTrendBarChart({
  buckets = [],
  isReady = false,
  counts = {},
  yTicks = [0, 5, 10],
  topTick = 10,
  timeLabels = [],
  bw = 18,
  gap = 8,
}) {
  const [hoverBar, setHoverBar] = useState(null);
  const [hoverStatus, setHoverStatus] = useState(null);
  const bodyRef = useRef(null);

  const showBucketTip = (i, kind, e) => {
    const box = bodyRef.current?.getBoundingClientRect();
    if (!box) return;
    setHoverBar({ i, kind, x: e.clientX - box.left, y: e.clientY - box.top, w: box.width });
  };

  const showStatusTip = (bar, e) => {
    const box = bodyRef.current?.getBoundingClientRect();
    if (!box) return;
    setHoverStatus({ bar, x: e.clientX - box.left, y: e.clientY - box.top, w: box.width });
  };

  const showSummary = isReady || buckets.length === 0;
  const statusBars = showSummary
    ? [
        { key: 'done', tone: 'done', label: 'Completed', value: counts.done || 0, cls: 'cr-bar-success' },
        { key: 'failed', tone: 'failed', label: 'Failed', value: counts.failed || 0, cls: 'cr-bar-failed' },
        { key: 'running', tone: 'running', label: 'Running', value: counts.running || 0, cls: 'cr-bar-running' },
      ]
    : [];
  const maxStatus = Math.max(1, ...statusBars.map((b) => b.value));
  const summaryTicks = niceTicks(maxStatus, 4);
  const summaryTop = summaryTicks[summaryTicks.length - 1] || 1;
  const activeTicks = showSummary ? summaryTicks : yTicks;
  const activeTop = showSummary ? summaryTop : topTick;

  return (
    <div className="cr-trend-chart-body" ref={bodyRef}>
      <svg viewBox={`0 0 ${W} ${H}`} className="cr-trend-svg" preserveAspectRatio="none">
        {activeTicks.map((val) => {
          const y = P.t + IH - (val / activeTop) * IH;
          return (
            <g key={val}>
              <line x1={P.l} y1={y} x2={W - P.r} y2={y} className="cr-grid-line" />
              <text x={P.l - 6} y={y + 3.5} className="cr-axis-label" textAnchor="end">
                {val}
              </text>
            </g>
          );
        })}

        {showSummary ? (
          statusBars.map((bar, i) => {
            const slotW = IW / statusBars.length;
            const barW = Math.min(34, slotW * 0.56);
            const x = P.l + i * slotW + (slotW - barW) / 2;
            const h = bar.value > 0 ? Math.max(4, (bar.value / activeTop) * IH) : 2;
            const y = P.t + IH - h;
            return (
              <g key={bar.key}>
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={h}
                  rx="3"
                  className={bar.value > 0 ? bar.cls : 'cr-bar-zero'}
                  onMouseEnter={(e) => showStatusTip(bar, e)}
                  onMouseMove={(e) => showStatusTip(bar, e)}
                  onMouseLeave={() => setHoverStatus(null)}
                />
                <text
                  x={x + barW / 2}
                  y={H - 4}
                  className="cr-axis-label"
                  textAnchor="middle"
                >
                  {bar.label}
                </text>
              </g>
            );
          })
        ) : (
          <>
            {buckets.map((b, i) => {
              const groupX = P.l + i * (bw + gap);
              const active = SERIES.filter((s) => (b[s.key] || 0) > 0);
              const count = active.length || 1;
              const subGap = count > 1 ? 2 : 0;
              const subW = Math.max(3, (bw - subGap * (count - 1)) / count);
              return (
                <g key={i}>
                  {active.map((s, idx) => {
                    const val = b[s.key] || 0;
                    const h = Math.max(2, Math.min(IH, (val / activeTop) * IH));
                    const x = groupX + idx * (subW + subGap);
                    const y = Math.max(P.t, P.t + IH - h);
                    return (
                      <rect
                        key={s.key}
                        x={x}
                        y={y}
                        width={subW}
                        height={h}
                        rx="2"
                        className={s.cls}
                        onMouseEnter={(e) => showBucketTip(i, s.key, e)}
                        onMouseMove={(e) => showBucketTip(i, s.key, e)}
                        onMouseLeave={() => setHoverBar(null)}
                      />
                    );
                  })}
                </g>
              );
            })}
            {timeLabels.map((lbl, idx) => (
              <text
                key={idx}
                x={lbl.x}
                y={H - 4}
                className="cr-axis-label"
                textAnchor={lbl.anchor}
              >
                {lbl.text}
              </text>
            ))}
          </>
        )}
      </svg>

      {!showSummary && hoverBar && buckets[hoverBar.i] ? (
        <TrendTip
          bucket={buckets[hoverBar.i]}
          kind={hoverBar.kind}
          x={hoverBar.x}
          y={hoverBar.y}
          width={hoverBar.w}
        />
      ) : null}

      {showSummary && hoverStatus ? (
        <ChartTip
          title="Current Workflow"
          rows={[{ tone: hoverStatus.bar.tone, label: hoverStatus.bar.label, value: hoverStatus.bar.value }]}
          x={hoverStatus.x}
          y={hoverStatus.y}
          width={hoverStatus.w}
        />
      ) : null}
    </div>
  );
}

export default JobTrendBarChart;
