/**
 * Pure helpers for the Start Run wizard (NEXO S2-30): the run-now / run-preview body and how the preview is shown.
 *
 * The backend reads npr_start_at in the workflow time zone. The UI takes the offset from the workflow's own "now"
 * (GET /schedule/ → { now: "2026-11-27T08:14:03+03:00" }), so the time the operator types is a workflow-zone wall time.
 */

export const ASAP = 'ASAP';
export const RELATIVE = 'RELATIVE';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

const pad = (n) => String(n).padStart(2, '0');

/** "+03:00" from an ISO date-time with an offset ("Z" → "+00:00"); "" when it has none. */
export function offsetOf(iso) {
  if (typeof iso !== 'string') return '';
  const m = iso.match(/(Z|[+-]\d{2}:\d{2})$/);
  if (!m) return '';
  return m[1] === 'Z' ? '+00:00' : m[1];
}

/** The wall-clock "YYYY-MM-DDTHH:MM" of an ISO date-time as written (no conversion to the browser's zone). */
function wallClock(iso) {
  if (typeof iso !== 'string') return null;
  const m = iso.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/);
  return m ? { date: m[1], hour: Number(m[2]), minute: Number(m[3]) } : null;
}

function browserNow() {
  const d = new Date();
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    hour: d.getHours(),
    minute: d.getMinutes(),
  };
}

function addDays(date, days) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Today's date in the workflow zone (from its "now"), else the browser's. */
export function todayIn(nowIso) {
  return (wallClock(nowIso) || browserNow()).date;
}

/** A sensible default NPR start: the next full hour in the workflow zone, as a datetime-local value. */
export function defaultNprStart(nowIso) {
  const now = wallClock(nowIso) || browserNow();
  const hour = now.hour + 1;
  return hour >= 24 ? `${addDays(now.date, 1)}T00:00` : `${now.date}T${pad(hour)}:00`;
}

/** "2026-11-27T09:00" + "+03:00" → "2026-11-27T09:00:00+03:00". Without an offset the backend uses the workflow zone. */
export function buildNprStartAt(localValue, offset = '') {
  if (!LOCAL_DT_RE.test(localValue || '')) return null;
  return `${localValue}:00${offset || ''}`;
}

/**
 * The current minute in the workflow zone as a datetime-local value ("YYYY-MM-DDTHH:MM"), from its UTC offset ("+03:00");
 * the browser's own clock when the offset is not known. Used as the earliest NPR start the picker allows.
 */
export function nowLocalValue(offset, nowMs = Date.now()) {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(offset || '');
  if (!m) {
    const n = browserNow();
    return `${n.date}T${pad(n.hour)}:${pad(n.minute)}`;
  }
  const minutes = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  const d = new Date(nowMs + minutes * 60000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

// ── NPR start picker: only the present and future are offered (date ≥ today; hours and minutes ≥ now on today) ──

/** Minutes offered in the picker. */
export const MINUTE_STEP = 5;

/** "2026-11-26T20:05" → { date: '2026-11-26', hour: 20, minute: 5 }; empty parts for anything else. */
export function splitLocal(value) {
  if (!LOCAL_DT_RE.test(value || '')) return { date: '', hour: null, minute: null };
  return {
    date: value.slice(0, 10),
    hour: Number(value.slice(11, 13)),
    minute: Number(value.slice(14, 16)),
  };
}

export function joinLocal(date, hour, minute) {
  return `${date}T${pad(hour)}:${pad(minute)}`;
}

const steps = (count, step) => Array.from({ length: Math.ceil(count / step) }, (_, i) => i * step);

/** The minutes of `hour` on `date` that are not before `minStart`. */
export function allowedMinutes(date, hour, minStart, step = MINUTE_STEP) {
  const all = steps(60, step);
  const min = splitLocal(minStart);
  if (!min.date || date > min.date) return all;
  if (date < min.date || hour < min.hour) return [];
  if (hour > min.hour) return all;
  return all.filter((m) => m >= min.minute);
}

/** The hours of `date` that still have at least one allowed minute. */
export function allowedHours(date, minStart, step = MINUTE_STEP) {
  return steps(24, 1).filter((h) => allowedMinutes(date, h, minStart, step).length > 0);
}

/**
 * `value` moved onto the picker's grid and not before `minStart`: the same date, hour and minute when they are allowed, else the
 * first allowed ones (the next day at 00:00 when today has no slot left).
 */
export function snapNprStart(value, minStart, step = MINUTE_STEP) {
  const min = splitLocal(minStart);
  let { date, hour, minute } = splitLocal(value);
  if (!date || (min.date && date < min.date))
    ({ date, hour, minute } = { date: min.date || date, hour: 0, minute: 0 });
  if (!date) return value;
  let hours = allowedHours(date, minStart, step);
  if (!hours.length) {
    date = addDays(date, 1);
    hour = 0;
    minute = 0;
    hours = allowedHours(date, minStart, step);
  }
  const h = hours.includes(hour) ? hour : (hours.find((x) => x > (hour ?? -1)) ?? hours[0]);
  const minutes = allowedMinutes(date, h, minStart, step);
  const m = minutes.includes(minute)
    ? minute
    : (minutes.find((x) => x > (minute ?? -1)) ?? minutes[0]);
  return joinLocal(date, h, m);
}

/** What the timing step still needs before the wizard can go on, or '' when it is complete. `minStart` = now (nowLocalValue). */
export function timingError({ businessDate, mode, nprStart, minStart }) {
  if (!DATE_RE.test(businessDate || '')) return 'The business date is not known yet.';
  if (mode !== ASAP && mode !== RELATIVE) return 'Choose ASAP or Relative timing.';
  if (mode === RELATIVE) {
    if (!LOCAL_DT_RE.test(nprStart || ''))
      return 'Relative timing needs the NPR start date and time.';
    if (minStart && nprStart < minStart)
      return 'The NPR start time cannot be in the past. Choose a time from now on.';
  }
  return '';
}

/** How the workflow time zone is named to the operator. The backend calls an unset zone "this PC's local time" (its own PC). */
export function zoneText(label, offset) {
  if (!label) return 'the workflow time zone';
  const name = /this PC's local time/i.test(label) ? "the server's local time" : label;
  return offset ? `${name} (UTC${offset})` : name;
}

/** The timing part of the run-now / run-preview body. npr_start_at is only sent for RELATIVE. */
export function timingBody({ mode, businessDate, nprStart, offset }) {
  const body = { timing_mode: mode === RELATIVE ? RELATIVE : ASAP };
  if (DATE_RE.test(businessDate || '')) body.business_date = businessDate;
  if (body.timing_mode === RELATIVE) {
    const at = buildNprStartAt(nprStart, offset);
    if (at) body.npr_start_at = at;
  }
  return body;
}

/** The preview body: the timing plus the workflows (folders) the run covers; the whole XML when none. */
export function previewBody(timing, folders) {
  return { ...timing, ...(folders?.length ? { folders } : {}) };
}

/** A preview's day offset as text: 1 means the job starts after midnight. */
export function dayOffsetLabel(offset) {
  if (offset === null || offset === undefined || offset === 0) return 'Same day';
  if (offset === 1) return '+1 (after midnight)';
  if (offset > 1) return `+${offset} days`;
  return `${offset} day${offset === -1 ? '' : 's'}`;
}

/** "2026-11-27T09:00:00+03:00" → "2026-11-27 09:00", in the zone it was written in; "—" for null (ASAP / untimed). */
export function formatPlanned(iso) {
  const w = wallClock(iso);
  return w ? `${w.date} ${pad(w.hour)}:${pad(w.minute)}` : '—';
}

/** The preview's response as rows and warnings, tolerant of a missing or odd payload. */
export function normalizePreview(data) {
  const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
  const warnings = Array.isArray(data?.warnings)
    ? data.warnings.filter((w) => typeof w === 'string')
    : [];
  return {
    rows: jobs.map((j) => ({
      job: j.job ?? j.name ?? '',
      folder: j.folder ?? '',
      originalTime: j.original_time ?? null,
      plannedStart: j.planned_start ?? null,
      dayOffset: j.day_offset ?? null,
      notOrdered: j.not_ordered ?? null,
    })),
    warnings,
  };
}

/** First and last planned start of a RELATIVE preview (ISO strings), or null when nothing is timed. */
export function plannedWindow(rows) {
  const planned = rows.map((r) => r.plannedStart).filter(Boolean);
  if (!planned.length) return null;
  const byInstant = [...planned].sort((a, b) => new Date(a) - new Date(b));
  return { first: byInstant[0], last: byInstant[byInstant.length - 1] };
}

export function timingLabel(mode) {
  const m = String(mode ?? '').trim().toUpperCase();
  if (m === ASAP) return 'ASAP';
  if (m === RELATIVE) return 'Relative';
  return '';
}

export function timingText(run) {
  const label = timingLabel(run?.timing_mode);
  if (!label) return '—';
  if (label === 'Relative' && run?.npr_start_at) return `Relative · NPR start ${formatPlanned(run.npr_start_at)}`;
  return label;
}
