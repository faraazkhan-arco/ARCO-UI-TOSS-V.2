const R = 48;
const CIRC = 2 * Math.PI * R;
const W = 232;
const H = 132;
const CX = W / 2;
const CY = H / 2;
const LABEL_R = 55;
const GAP = 26;

/**
 * The ring of the Run Status card: the progress in the middle, one slice per outcome, and each slice named with its percentage just
 * outside the ring. slices = [{ key, name, n, share, pct }] (see runSummary).
 */
export function RunRing({ slices, pct, label }) {
  let acc = 0;
  const arcs = slices.map((s) => {
    const len = s.share * CIRC;
    const mid = (acc / CIRC + s.share / 2) * 360;
    const arc = { ...s, len, offset: -acc, mid };
    acc += len;
    return arc;
  });

  // labels outside the ring: at the middle of each slice, kept apart on each side
  const labels = arcs.map((a) => {
    const rad = (a.mid * Math.PI) / 180;
    return {
      ...a,
      side: Math.sin(rad) >= 0 ? 'r' : 'l',
      x: CX + LABEL_R * Math.sin(rad),
      y: CY - LABEL_R * Math.cos(rad),
    };
  });
  for (const side of ['r', 'l']) {
    const col = labels.filter((l) => l.side === side).sort((p, q) => p.y - q.y);
    col.forEach((l, i) => {
      if (i > 0 && l.y - col[i - 1].y < GAP) l.y = col[i - 1].y + GAP;
      l.y = Math.min(H - 14, Math.max(14, l.y));
    });
  }

  return (
    <div className="cr-rr">
      <svg viewBox="0 0 130 130" className="cr-rr-svg" aria-hidden="true">
        <circle cx="65" cy="65" r={R} className="cr-ring-bg" />
        {arcs.map((a) => (
          <circle
            key={a.key}
            cx="65"
            cy="65"
            r={R}
            className={`cr-ring-seg ${a.key}`}
            strokeDasharray={`${a.len} ${CIRC - a.len}`}
            strokeDashoffset={a.offset}
          />
        ))}
      </svg>
      <div className="cr-ring-center">
        <span className="cr-ring-pct">{pct}%</span>
        {/* <span className="cr-ring-done-lbl">{label}</span> */}
      </div>
      {labels.map((l) => (
        <span key={l.key} className={`cr-rr-lbl is-${l.side}`} style={{ left: l.x, top: l.y }}>
          <b className={`cr-rr-pct ${l.key}`}>{l.pct}%</b>
          <span>{l.name}</span>
        </span>
      ))}
    </div>
  );
}
