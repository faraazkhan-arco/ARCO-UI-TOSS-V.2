import { useEffect, useMemo, useRef, useState } from 'react';
import { CockpitIcon } from './IconSprite';
import { eodSchedulerService as svc, errorText } from '@services/eodSchedulerService';
import {
  ASAP,
  RELATIVE,
  allowedHours,
  allowedMinutes,
  dayOffsetLabel,
  joinLocal,
  snapNprStart,
  splitLocal,
  defaultNprStart,
  formatPlanned,
  normalizePreview,
  nowLocalValue,
  offsetOf,
  plannedWindow,
  previewBody,
  timingBody,
  timingError,
  todayIn,
  zoneText as describeZone,
} from './runWizardModel';

const STEPS = [
  { n: 1, label: 'Timing & preview' },
  { n: 2, label: 'Confirm' },
];

/**
 * Start Run wizard (NEXO S2-30): ASAP or Relative (+ NPR start) with the run preview → confirm. Replaces the direct "Run All Now".
 * The environment, the workflow(s) and the business date are shown, not chosen: the run is on the active environment, for the scope
 * the cockpit is on, and for today (the workflow zone's date).
 *
 * `onStart(body, onError)` starts the run and resolves to true when the engine accepted it; on a refusal (a 400 `message`, or the
 * engine's answer) it resolves false and passes the message to `onError`, shown on the confirm step.
 *
 * Props:
 *   env         the environment the run executes on (the cockpit's active one)
 *   folders     the workflows (folders) the run covers; empty / undefined = the whole XML
 *   scopeLabel  how the scope is described ("Whole XML" / "Workflow: X")
 *   filename    the active XML's file name, shown for context
 *   defaultName the run's name
 */
export function StartRunModal({
  isOpen,
  onClose,
  onStart,
  env = '',
  folders,
  scopeLabel = 'Whole XML',
  filename = '',
  defaultName = 'EOD Batch Run',
}) {
  const [step, setStep] = useState(1);
  const [businessDate, setBusinessDate] = useState('');
  const [mode, setMode] = useState(ASAP);
  const [nprStart, setNprStart] = useState('');
  const [zone, setZone] = useState({ label: '', offset: '' });
  const [preview, setPreview] = useState({
    loading: false,
    error: '',
    rows: [],
    warnings: [],
    loaded: false,
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const previewSeq = useRef(0);

  // Fresh wizard on every open. The workflow zone gives today's date (the business date), the default NPR start and the offset sent.
  useEffect(() => {
    if (!isOpen) return undefined;
    let alive = true;
    setStep(1);
    setMode(ASAP);
    setSubmitError('');
    setSubmitting(false);
    setPreview({ loading: false, error: '', rows: [], warnings: [], loaded: false });
    setBusinessDate(todayIn(null));
    setNprStart(snapNprStart(defaultNprStart(null), nowLocalValue('')));
    setZone({ label: '', offset: '' });
    if (env) {
      svc
        .getSchedule(env)
        .then((s) => {
          if (!alive || !s) return;
          const now = typeof s.now === 'string' ? s.now : '';
          setZone({ label: s.timezone || '', offset: offsetOf(now) });
          if (now) {
            setBusinessDate(todayIn(now));
            setNprStart(snapNprStart(defaultNprStart(now), nowLocalValue(offsetOf(now))));
          }
        })
        .catch(() => {
          // Without it the backend still reads the NPR start in the workflow zone (no offset sent).
        });
    }
    return () => {
      alive = false;
    };
  }, [isOpen, env]);

  const folderKey = (folders || []).join('\u0001');
  const timing = useMemo(
    () => timingBody({ mode, businessDate, nprStart, offset: zone.offset }),
    [mode, businessDate, nprStart, zone.offset],
  );
  const timingKey = JSON.stringify(timing);
  // The earliest NPR start allowed: now, in the workflow zone (re-read on every render, so it moves on as time passes).
  const minStart = nowLocalValue(zone.offset);
  const inputError = timingError({ businessDate, mode, nprStart, minStart });
  const npr = splitLocal(nprStart);
  const hourOptions = npr.date ? allowedHours(npr.date, minStart) : [];
  const minuteOptions =
    npr.date && npr.hour !== null ? allowedMinutes(npr.date, npr.hour, minStart) : [];

  // If the chosen start has slipped into the past (time moved on while the wizard was open), move it to the next allowed slot.
  useEffect(() => {
    if (isOpen && mode === RELATIVE && nprStart && nprStart < minStart)
      setNprStart(snapNprStart(nprStart, minStart));
  }, [isOpen, mode, nprStart, minStart]);

  // Relative only: ask the backend for the plan whenever the timing changes (debounced). It starts and stores nothing.
  // ASAP has no times to show, so it has no preview.
  useEffect(() => {
    if (!isOpen || step !== 1 || !env) return undefined;
    if (mode !== RELATIVE || inputError) {
      setPreview({ loading: false, error: '', rows: [], warnings: [], loaded: false });
      return undefined;
    }
    const seq = ++previewSeq.current;
    setPreview((p) => ({ ...p, loading: true, error: '' }));
    const t = setTimeout(() => {
      svc
        .previewRun(env, previewBody(timing, folders))
        .then((data) => {
          if (seq !== previewSeq.current) return;
          const { rows, warnings } = normalizePreview(data);
          setPreview({ loading: false, error: '', rows, warnings, loaded: true });
        })
        .catch((err) => {
          if (seq !== previewSeq.current) return;
          setPreview({
            loading: false,
            error: errorText(err),
            rows: [],
            warnings: [],
            loaded: false,
          });
        });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, step, env, timingKey, folderKey, inputError]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const canNext =
    !inputError && (mode === ASAP || (preview.loaded && !preview.loading && !preview.error));
  const planWindow = mode === RELATIVE ? plannedWindow(preview.rows) : null;
  const timedJobs = preview.rows.filter((r) => r.originalTime).length;
  const untimedJobs = preview.rows.length - timedJobs;
  const skippedJobs = preview.rows.filter((r) => r.notOrdered).length;
  const zoneText = describeZone(zone.label, zone.offset);
  const scopeText = `${scopeLabel}${filename ? ` · ${filename}` : ''}`;

  // Relative only moves jobs that have a planned time (TIMEFROM) in the XML; the others start when their prerequisites are met.
  const plannedText = (r) => {
    if (r.notOrdered) return 'Not run';
    if (r.plannedStart) return formatPlanned(r.plannedStart);
    if (mode === ASAP) return 'ASAP';
    return 'When prerequisites are met';
  };

  const close = () => {
    if (!submitting) onClose();
  };

  const start = async () => {
    setSubmitting(true);
    setSubmitError('');
    const ok = await onStart(
      {
        ...timing,
        ...(folders?.length ? { folders } : {}),
        name: defaultName,
        allow_overlap: false,
      },
      (message) => setSubmitError(message || 'The run was not started.'),
    );
    setSubmitting(false);
    if (ok) onClose();
  };

  return (
    <div
      className="cr-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      role="presentation"
    >
      <div
        className="cr-modal-card cr-wizard"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cr-wizard-title"
      >
        <header className="cr-modal-header">
          <h3 id="cr-wizard-title">Start New Batch Run</h3>
          <button
            type="button"
            className="cr-modal-close"
            onClick={close}
            aria-label="Close"
            disabled={submitting}
          >
            <CockpitIcon name="i-x" className="sm" />
          </button>
        </header>

        <ol className="cr-wizard-steps" aria-label="Steps">
          {STEPS.map((s) => (
            <li
              key={s.n}
              className={`cr-wizard-step${s.n === step ? ' is-current' : ''}${s.n < step ? ' is-done' : ''}`}
              aria-current={s.n === step ? 'step' : undefined}
            >
              <span className="cr-wizard-step-num">{s.n < step ? '✓' : s.n}</span>
              <span className="cr-wizard-step-label">{s.label}</span>
            </li>
          ))}
        </ol>

        <div className="cr-modal-form cr-wizard-body">
          {step === 1 && (
            <>
              <dl className="cr-wizard-facts">
                <div>
                  <dt>Environment</dt>
                  <dd>
                    <span className={`cr-env-pill active ${String(env).toLowerCase()}`}>
                      {String(env).toUpperCase()}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Workflow</dt>
                  <dd>
                    {scopeLabel}
                    {filename ? <span className="cr-form-hint"> · {filename}</span> : null}
                  </dd>
                </div>
                <div>
                  <dt>Business date</dt>
                  <dd className="mono">{businessDate || '—'}</dd>
                </div>
              </dl>

              <div className="cr-form-field">
                <span className="cr-form-label" id="wiz-mode-label">
                  Timing
                </span>
                <div className="cr-wizard-modes" role="radiogroup" aria-labelledby="wiz-mode-label">
                  {[
                    {
                      value: ASAP,
                      title: 'ASAP',
                      text: 'Every job starts as soon as its prerequisites are met. No time gates.',
                    },
                    {
                      value: RELATIVE,
                      title: 'Relative',
                      text: 'Jobs keep their production spacing, shifted to start at the NPR start time.',
                      disabled: true,
                    },
                  ].map((m) => (
                    <label
                      key={m.value}
                      htmlFor={`wiz-mode-${m.value}`}
                      aria-label={`${m.title}: ${m.text}`}
                      className={`cr-wizard-mode${mode === m.value ? ' is-selected' : ''}${m.disabled ? ' is-disabled' : ''}`}
                    >
                      <input
                        id={`wiz-mode-${m.value}`}
                        type="radio"
                        name="wiz-mode"
                        value={m.value}
                        checked={mode === m.value}
                        disabled={Boolean(m.disabled)}
                        onChange={() => setMode(m.value)}
                      />
                      <span>
                        <b>{m.title}</b>
                        <span className="cr-form-hint">{m.text}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              {mode === RELATIVE && (
                <div className="cr-form-field">
                  <span className="cr-form-label" id="wiz-npr-label">
                    NPR start time
                  </span>
                  {/* Date + hour + minute: the lists hold only the present and the future (the native time list cannot hide past hours). */}
                  <div className="cr-wizard-npr" role="group" aria-labelledby="wiz-npr-label">
                    <input
                      id="wiz-npr-date"
                      type="date"
                      className="cr-input"
                      aria-label="NPR start date"
                      value={npr.date}
                      min={splitLocal(minStart).date}
                      onChange={(e) =>
                        e.target.value &&
                        setNprStart(
                          snapNprStart(
                            joinLocal(e.target.value, npr.hour ?? 0, npr.minute ?? 0),
                            minStart,
                          ),
                        )
                      }
                      required
                    />
                    <select
                      className="cr-input"
                      aria-label="NPR start hour"
                      value={npr.hour ?? ''}
                      onChange={(e) =>
                        setNprStart(
                          snapNprStart(
                            joinLocal(npr.date, Number(e.target.value), npr.minute ?? 0),
                            minStart,
                          ),
                        )
                      }
                    >
                      {hourOptions.map((h) => (
                        <option key={h} value={h}>
                          {String(h).padStart(2, '0')}
                        </option>
                      ))}
                    </select>
                    <span aria-hidden="true">:</span>
                    <select
                      className="cr-input"
                      aria-label="NPR start minute"
                      value={npr.minute ?? ''}
                      onChange={(e) =>
                        setNprStart(joinLocal(npr.date, npr.hour ?? 0, Number(e.target.value)))
                      }
                    >
                      {minuteOptions.map((m) => (
                        <option key={m} value={m}>
                          {String(m).padStart(2, '0')}
                        </option>
                      ))}
                    </select>
                  </div>
                  <span className="cr-form-hint">
                    In {zoneText}. The earliest timed job starts at this time. Only present and
                    future times can be chosen.
                  </span>
                </div>
              )}

              {mode === RELATIVE && inputError ? (
                <div className="cr-wizard-alert is-error" role="alert">
                  {inputError}
                </div>
              ) : null}

              {mode === RELATIVE && (
                <div className="cr-form-field">
                  <div className="cr-wizard-preview-head">
                    <span className="cr-form-label">Preview</span>
                    {preview.loading ? (
                      <span className="cr-form-hint">Loading plan…</span>
                    ) : preview.loaded ? (
                      <span className="cr-form-hint">
                        {preview.rows.length} job{preview.rows.length === 1 ? '' : 's'}
                        {mode === RELATIVE ? ` · ${timedJobs} timed` : ''}
                        {skippedJobs ? ` · ${skippedJobs} not run` : ''}
                      </span>
                    ) : null}
                  </div>

                  {preview.error ? (
                    <div className="cr-wizard-alert is-error" role="alert">
                      {preview.error}
                    </div>
                  ) : null}

                  {preview.warnings.map((w) => (
                    <div key={w} className="cr-wizard-alert is-warn" role="status">
                      {w}
                    </div>
                  ))}

                  {mode === RELATIVE &&
                  preview.loaded &&
                  preview.rows.length > 0 &&
                  untimedJobs > 0 ? (
                    <div className="cr-wizard-alert is-info" role="status">
                      {timedJobs === 0
                        ? 'None of these jobs has a planned time (TIMEFROM) in the XML, so there is nothing to shift: Relative runs them the same as ASAP, each as soon as its prerequisites are met.'
                        : `${untimedJobs} of ${preview.rows.length} jobs have no planned time (TIMEFROM) in the XML. Relative shifts only the timed jobs; the others start as soon as their prerequisites are met.`}
                    </div>
                  ) : null}

                  {preview.loaded && (
                    <div className="cr-wizard-table-wrap">
                      <table className="cr-wizard-table">
                        <thead>
                          <tr>
                            <th>Job</th>
                            <th>Workflow</th>
                            <th>Original time</th>
                            <th>Planned start</th>
                            <th>Day offset</th>
                          </tr>
                        </thead>
                        <tbody>
                          {preview.rows.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="cr-wizard-empty">
                                No jobs in this run.
                              </td>
                            </tr>
                          ) : (
                            preview.rows.map((r) => (
                              <tr
                                key={`${r.folder}/${r.job}`}
                                className={r.notOrdered ? 'is-not-ordered' : undefined}
                              >
                                <td className="mono">
                                  {r.job}
                                  {r.notOrdered ? (
                                    <span className="cr-wizard-note">Not run: {r.notOrdered}</span>
                                  ) : null}
                                </td>
                                <td>{r.folder || '—'}</td>
                                <td className="mono">
                                  {r.originalTime || (
                                    <span className="cr-wizard-muted">No time set</span>
                                  )}
                                </td>
                                <td className={r.plannedStart ? 'mono' : 'cr-wizard-muted'}>
                                  {plannedText(r)}
                                </td>
                                <td className={r.originalTime ? undefined : 'cr-wizard-muted'}>
                                  {r.originalTime ? dayOffsetLabel(r.dayOffset) : '—'}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {step === 2 && (
            <>
              <dl className="cr-wizard-summary">
                <div>
                  <dt>Environment</dt>
                  <dd>{String(env).toUpperCase()}</dd>
                </div>
                <div>
                  <dt>Workflow</dt>
                  <dd>{scopeText}</dd>
                </div>
                <div>
                  <dt>Business date</dt>
                  <dd className="mono">{businessDate}</dd>
                </div>
                <div>
                  <dt>Timing</dt>
                  <dd>{mode === RELATIVE ? 'Relative' : 'ASAP'}</dd>
                </div>
                {mode === RELATIVE && (
                  <div>
                    <dt>NPR start</dt>
                    <dd className="mono">
                      {formatPlanned(timing.npr_start_at)}{' '}
                      <span className="cr-form-hint">{zoneText}</span>
                    </dd>
                  </div>
                )}
                {mode === RELATIVE && (
                  <div>
                    <dt>Jobs</dt>
                    <dd>
                      {preview.rows.length} ({timedJobs} timed
                      {skippedJobs ? `, ${skippedJobs} not run` : ''})
                    </dd>
                  </div>
                )}
                {planWindow && (
                  <div>
                    <dt>Planned window</dt>
                    <dd className="mono">
                      {formatPlanned(planWindow.first)} → {formatPlanned(planWindow.last)}
                    </dd>
                  </div>
                )}
              </dl>

              {preview.warnings.map((w) => (
                <div key={w} className="cr-wizard-alert is-warn" role="status">
                  {w}
                </div>
              ))}

              {submitError ? (
                <div className="cr-wizard-alert is-error" role="alert">
                  {submitError}
                </div>
              ) : null}

              {submitting ? (
                <p className="cr-form-hint" role="status">
                  Waiting for the engine to accept the run (up to 30 seconds)…
                </p>
              ) : null}
            </>
          )}

          <footer className="cr-modal-footer">
            {step === 1 ? (
              <button type="button" className="cr-btn outline sm" onClick={close}>
                Cancel
              </button>
            ) : (
              <button
                type="button"
                className="cr-btn outline sm"
                onClick={() => {
                  setSubmitError('');
                  setStep(1);
                }}
                disabled={submitting}
              >
                Back
              </button>
            )}
            {step === 1 ? (
              <button
                type="button"
                className="cr-btn primary sm"
                onClick={() => setStep(2)}
                disabled={!canNext}
              >
                Next
              </button>
            ) : (
              <button
                type="button"
                className="cr-btn primary sm"
                onClick={start}
                disabled={submitting}
              >
                <CockpitIcon name="i-play" className="xs" />{' '}
                {submitting ? 'Starting…' : 'Start Run'}
              </button>
            )}
          </footer>
        </div>
      </div>
    </div>
  );
}

export default StartRunModal;
