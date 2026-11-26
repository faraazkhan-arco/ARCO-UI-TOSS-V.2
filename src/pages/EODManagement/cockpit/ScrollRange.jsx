import { useEffect, useState } from 'react';

/**
 * Which rows of a vertically scrolling table are on screen right now.
 * Attach `ref` to the scrolling container that holds the <table>. `total` is the full row count.
 * `resetKey` changes (a new search or filter) send the view back to the top.
 */
export function useScrollRange(total, resetKey = '') {
  const [el, setEl] = useState(null);
  const [range, setRange] = useState({ first: 0, last: 0 });

  useEffect(() => {
    if (!el) return undefined;
    el.scrollTop = 0;
    let frame = 0;

    const compute = () => {
      frame = 0;
      if (!total) {
        setRange((r) => (r.first === 0 && r.last === 0 ? r : { first: 0, last: 0 }));
        return;
      }
      const rows = el.querySelectorAll('tbody > tr');
      const headH = el.querySelector('thead')?.offsetHeight || 0;
      const top = el.scrollTop + headH;
      const bottom = el.scrollTop + el.clientHeight;
      let first = 0;
      let last = 0;
      for (let i = 0; i < rows.length; i += 1) {
        const r = rows[i];
        if (r.offsetTop + r.offsetHeight > top + 1 && r.offsetTop < bottom - 1) {
          if (!first) first = i + 1;
          last = i + 1;
        } else if (first) {
          break;
        }
      }
      if (!first) {
        first = 1;
        last = Math.min(total, rows.length || 1);
      }
      last = Math.min(last, total);
      setRange((r) => (r.first === first && r.last === last ? r : { first, last }));
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(compute);
    };

    compute();
    el.addEventListener('scroll', schedule, { passive: true });
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    observer?.observe(el);
    return () => {
      el.removeEventListener('scroll', schedule);
      observer?.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [el, total, resetKey]);

  return { ref: setEl, total, first: total ? range.first : 0, last: total ? range.last : 0 };
}

/** Bottom-right of a table: "Showing 10–20 of 50 runs". Reads "Showing 0–0 of 0 runs" when empty. */
export function ScrollRangeFooter({ range, label = 'rows' }) {
  return (
    <div className="cr-range">
      Showing {range.first}–{range.last} of {range.total} {label}
    </div>
  );
}

export default ScrollRangeFooter;
