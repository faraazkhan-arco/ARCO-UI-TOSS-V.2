import { useEffect, useState } from 'react';

import { ProgressTooltip } from '../ProjectMonitoring/components/ProgressTooltip';

const SHORT_MAX = 48;
const SKIP_SELECTOR = 'aside, nav, header, [class*="sidebar"], [class*="topbar"], [class*="navbar"]';

/**
 * Restyles native `title` tooltips on the EOD Management 2 page to the Project Monitoring summary tooltip.
 * The title is moved to `data-eod-tip` while hovered (suppressing the browser tooltip) and restored on leave.
 * Schedule tab (sc- classes) and sidebar/topbar/navbar elements are left untouched.
 */
export function EodTooltips() {
  const [tip, setTip] = useState(null);

  useEffect(() => {
    let current = null;

    const restore = () => {
      if (current) {
        const t = current.getAttribute('data-eod-tip');
        if (t != null && !current.hasAttribute('title')) current.setAttribute('title', t);
        current.removeAttribute('data-eod-tip');
        current = null;
      }
      setTip(null);
    };

    const isSkipped = (el) => {
      if (el.closest(SKIP_SELECTOR)) return true;
      // Schedule tab: any ancestor carrying an `sc-` prefixed class token
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        if (typeof n.className === 'string' && n.className.split(/\s+/).some((c) => c.startsWith('sc-'))) return true;
      }
      return false;
    };

    const onOver = (e) => {
      const target = e.target instanceof Element ? e.target.closest('[title]') : null;
      if (!target || target === current) return;
      const text = (target.getAttribute('title') || '').trim();
      if (!text || isSkipped(target)) return;
      if (current) restore();
      current = target;
      target.setAttribute('data-eod-tip', text);
      target.removeAttribute('title');
      const long = text.length > SHORT_MAX;
      setTip({
        title: long ? 'Details' : text,
        description: long ? text : undefined,
        rect: target.getBoundingClientRect(),
      });
    };

    const onOut = (e) => {
      if (!current) return;
      const to = e.relatedTarget;
      if (to instanceof Node && current.contains(to)) return;
      restore();
    };

    document.addEventListener('mouseover', onOver);
    document.addEventListener('mouseout', onOut);
    document.addEventListener('mousedown', restore, true);
    window.addEventListener('scroll', restore, true);
    return () => {
      document.removeEventListener('mouseover', onOver);
      document.removeEventListener('mouseout', onOut);
      document.removeEventListener('mousedown', restore, true);
      window.removeEventListener('scroll', restore, true);
      restore();
    };
  }, []);

  return (
    <ProgressTooltip
      visible={!!tip}
      state="none"
      title={tip?.title}
      description={tip?.description}
      targetRect={tip?.rect}
      placement="top"
    />
  );
}

export default EodTooltips;
