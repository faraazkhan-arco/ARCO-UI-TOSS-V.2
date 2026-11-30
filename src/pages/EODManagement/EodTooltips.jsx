import { useEffect, useState } from 'react';

import { ProgressTooltip } from '../ProjectMonitoring/components/ProgressTooltip';

const SHORT_MAX = 48;
const SKIP_SELECTOR =
  'aside, nav, [class*="sidebar"], [class*="topbar"], [class*="navbar"], [data-native-tooltip="true"], .cr-refresh-btn, .eodw-files-actions, .cr-job-actions-cell, .sched-actions, .cr-btn.sm.outline, .jsv-modal';

/**
 * Restyles native `title` tooltips on the EOD Management 2 page to the Project Monitoring summary tooltip.
 * Moves `title` to `data-eod-tip` on the hovered element and any `[title]` ancestors while hovered
 * (and re-suppresses if React re-renders `title` back onto the DOM), preventing duplicate browser tooltips.
 */
export function EodTooltips() {
  const [tip, setTip] = useState(null);

  useEffect(() => {
    let current = null;
    let suppressed = []; // [{ el, title }]
    let observer = null;

    const restore = () => {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      for (const { el } of suppressed) {
        const t = el.getAttribute('data-eod-tip');
        if (t != null && !el.hasAttribute('title')) el.setAttribute('title', t);
        el.removeAttribute('data-eod-tip');
      }
      suppressed = [];
      current = null;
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

    const suppressElementTitle = (el) => {
      const t = el.getAttribute('title');
      if (t == null) return null;
      el.setAttribute('data-eod-tip', t);
      el.removeAttribute('title');
      return t;
    };

    const updateTip = (el, text) => {
      const long = text.length > SHORT_MAX;
      const customTitle = el.getAttribute('data-tip-title');
      setTip({
        title: long ? customTitle || 'Details' : text,
        description: long ? text : undefined,
        rect: el.getBoundingClientRect(),
      });
    };

    const onOver = (e) => {
      const target = e.target instanceof Element ? e.target.closest('[title]') : null;
      if (!target || target === current) return;
      const text = (target.getAttribute('title') || '').trim();
      if (!text || isSkipped(target)) return;
      if (current) restore();

      current = target;
      // Suppress `title` on target AND any ancestor `[title]` so browser cannot show a parent's native tooltip
      const chain = [];
      for (let node = target; node && node !== document.body; node = node.parentElement) {
        if (node.hasAttribute('title')) {
          suppressElementTitle(node);
          chain.push({ el: node });
        }
      }
      suppressed = chain;

      // If React re-renders (e.g. 1s cockpit tick) and re-adds `title`, suppress it immediately
      observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type === 'attributes' && m.attributeName === 'title' && m.target instanceof Element) {
            const nextText = suppressElementTitle(m.target);
            if (m.target === current && nextText && nextText.trim()) {
              updateTip(current, nextText.trim());
            }
          }
        }
      });
      for (const { el } of suppressed) {
        observer.observe(el, { attributes: true, attributeFilter: ['title'] });
      }

      updateTip(target, text);
    };

    const onOut = (e) => {
      if (!current) return;
      const to = e.relatedTarget;
      if (to instanceof Node && current.contains(to)) return;
      restore();
    };

    document.addEventListener('mouseover', onOver, true);
    document.addEventListener('mouseout', onOut, true);
    document.addEventListener('mousedown', restore, true);
    window.addEventListener('scroll', restore, true);
    return () => {
      document.removeEventListener('mouseover', onOver, true);
      document.removeEventListener('mouseout', onOut, true);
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
      className="eod-tip"
    />
  );
}

export default EodTooltips;
