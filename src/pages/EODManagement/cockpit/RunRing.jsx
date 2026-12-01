import { useRef, useState } from 'react';
import { ChartTip } from './TrendTip';

const CX = 60;
const CY = 60;
const R = 54;

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function wedgePath(cx, cy, r, startAngle, endAngle) {
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 1 ${end.x} ${end.y} Z`;
}

/**
 * Solid pie chart for the Run Status card with pill count badges underneath
 * and an interactive ChartTip tooltip matching Job Status Trend.
 * slices = [{ key, name, n, share, pct }] (see runSummary).
 */
export function RunRing({ slices = [], label = 'Ready' }) {
  const [hover, setHover] = useState(null);
  const wrapRef = useRef(null);

  let acc = 0;
  const wedges = slices.map((s) => {
    const startAngle = acc * 360;
    const sweep = s.share * 360;
    const endAngle = startAngle + sweep;
    acc += s.share;
    return { ...s, startAngle, endAngle };
  });

  const showTip = (slice, e) => {
    const box = wrapRef.current?.getBoundingClientRect();
    if (!box) return;
    setHover({
      slice,
      x: e.clientX - box.left,
      y: e.clientY - box.top,
      w: box.width,
    });
  };

  return (
    <div className="cr-rr" ref={wrapRef}>
      <svg viewBox="0 0 120 120" className="cr-pie-svg" role="img" aria-label={`Run status: ${label}`}>
        {wedges.length === 0 ? (
          <circle cx={CX} cy={CY} r={R} className="cr-pie-empty" />
        ) : wedges.length === 1 ? (
          <circle
            cx={CX}
            cy={CY}
            r={R}
            className={`cr-pie-slice ${wedges[0].key}`}
            onMouseEnter={(e) => showTip(wedges[0], e)}
            onMouseMove={(e) => showTip(wedges[0], e)}
            onMouseLeave={() => setHover(null)}
          />
        ) : (
          wedges.map((w) => (
            <path
              key={w.key}
              d={wedgePath(CX, CY, R, w.startAngle, w.endAngle)}
              className={`cr-pie-slice ${w.key}`}
              onMouseEnter={(e) => showTip(w, e)}
              onMouseMove={(e) => showTip(w, e)}
              onMouseLeave={() => setHover(null)}
            />
          ))
        )}
      </svg>
      {hover ? (
        <ChartTip
          title={`${hover.slice.name} (${hover.slice.pct}%)`}
          rows={[{ tone: hover.slice.key, label: hover.slice.name, value: hover.slice.n }]}
          x={hover.x}
          y={hover.y}
          width={hover.w}
        />
      ) : null}
      {slices.length === 0 ? <span className="cr-pie-empty-label">{label}</span> : null}
    </div>
  );
}

/** Full-width bottom pill legend for the Run Status card (e.g. Failed [1]  Skipped [14]). */
export function RunStatusPills({ slices = [] }) {
  if (!slices.length) return null;
  return (
    <div className="cr-pie-legend cr-rs-bottom-pills">
      {slices.map((s) => (
        <div key={s.key} className="cr-pie-legend-item">
          <span className="cr-pie-legend-name">{s.name}</span>
          <span className={`cr-pie-legend-pill ${s.key}`}>{s.n}</span>
        </div>
      ))}
    </div>
  );
}
