import React, { useEffect, useState, useRef, useMemo } from 'react';
import { CockpitIcon } from './IconSprite';
import { getGroupColor } from './cockpitData';
import { eodSchedulerService as svc, errorText } from '@services/eodSchedulerService';
import { targetLabel, formatFullDateTime } from '../scheduler/schedulerModel';
import { AdminModal } from '@components/ui/AdminModal/AdminModal';
import { Button } from '@components/ui/Button/Button';
import { useToast } from '@hooks/useToast';
import { AlertTriangle, CheckCircle2, HelpCircle, Hourglass, XCircle } from 'lucide-react';
import { JobStateBadge } from './JobStateBadge';
import {
  blockedBy,
  isResolvable,
  jobState,
  resolveNoteError,
  RESOLVE_FAILED,
  RESOLVE_SUCCESS,
  waitingReason,
} from './jobStates';
import { timingText } from './runWizardModel';

import { jobBucket, normalizeJobState } from './cockpitUtils';
// the class of a status badge: done, failed, running, on-hold, waiting or skipped
const badgeClass = (status) => {
  const b = jobBucket(status);
  return b === 'hold' ? 'on-hold' : b;
};

export function JobDetailDrawer({
  jobName,
  job,
  allJobs = [],
  env,
  runId,
  timingMode,
  nprStartAt,
  canResolve = false,
  onClose,
  onJobAction,
  canRun = false,
  onFocusScope,
  onResolved,
}) {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState('details'); // 'details' | 'log'
  const [logText, setLogText] = useState('');
  const [logLoading, setLogLoading] = useState(false);
  const [logError, setLogError] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [predModalOpen, setPredModalOpen] = useState(false);
  const [resolveOutcome, setResolveOutcome] = useState(null);
  const [resolveNote, setResolveNote] = useState('');
  const [resolveError, setResolveError] = useState('');
  const [resolveBusy, setResolveBusy] = useState(false);

  // Dynamic drag-to-resize logic (anchored to viewport right)
  const [drawerWidth, setDrawerWidth] = useState(() => {
    try {
      const saved = localStorage.getItem('toss.cockpit.drawerWidth');
      const parsed = saved ? parseInt(saved, 10) : 480;
      return isNaN(parsed) || parsed < 380 ? 480 : Math.min(parsed, Math.floor(window.innerWidth * 0.92));
    } catch (_) {
      return 480;
    }
  });
  const [isResizing, setIsResizing] = useState(false);
  const resizeStartXRef = useRef(0);
  const resizeStartWidthRef = useRef(drawerWidth);

  const isWide = drawerWidth >= 680;

  const handleStartResize = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsResizing(true);
    resizeStartXRef.current = e.clientX;
    resizeStartWidthRef.current = drawerWidth;

    const handleMouseMove = (ev) => {
      // Anchored to right edge: moving cursor left expands width
      const delta = resizeStartXRef.current - ev.clientX;
      const nextWidth = resizeStartWidthRef.current + delta;
      const minW = 380;
      const maxW = Math.max(minW, Math.floor(window.innerWidth * 0.92));
      const clamped = Math.min(Math.max(nextWidth, minW), maxW);
      setDrawerWidth(clamped);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      setDrawerWidth((finalWidth) => {
        try {
          localStorage.setItem('toss.cockpit.drawerWidth', String(finalWidth));
        } catch (e) {
          /* ignore storage quota error */
        }
        return finalWidth;
      });
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  useEffect(() => {
    let cancelled = false;
    async function fetchLog() {
      if (!env || !jobName || activeTab !== 'log') return;
      setLogLoading(true);
      setLogError(null);
      try {
        const text = await svc.getRunLog(env, runId || 'latest', jobName);
        if (!cancelled) setLogText(text || 'No log output captured for this job yet.');
      } catch (err) {
        if (!cancelled) setLogError(errorText(err));
      } finally {
        if (!cancelled) setLogLoading(false);
      }
    }
    fetchLog();
    return () => {
      cancelled = true;
    };
  }, [env, runId, jobName, activeTab]);

  // Compute all predecessors and their live statuses from allJobs
  const predecessorsInfo = useMemo(() => {
    if (!jobName) return [];
    const jobsMap = new Map((allJobs || []).map((j) => [j.name, j]));
    const predSet = new Set();

    if (Array.isArray(job?.predecessors)) {
      job.predecessors.forEach((p) => predSet.add(p));
    }
    if (Array.isArray(job?.waits_for)) {
      job.waits_for.forEach((wf) => {
        if (jobsMap.has(wf)) predSet.add(wf);
      });
    }
    for (const other of allJobs || []) {
      if (Array.isArray(other.successors) && other.successors.includes(jobName)) {
        predSet.add(other.name);
      }
    }

    return Array.from(predSet).map((pName) => {
      const pJob = jobsMap.get(pName);
      const pStatus = pJob?.status || 'Waiting';
      const isComplete = jobBucket(pStatus) === 'done';
      return {
        name: pName,
        status: pStatus,
        group: pJob?.group || pJob?.folder || 'EOD-CORE',
        isComplete,
        job: pJob,
      };
    });
  }, [jobName, job?.predecessors, job?.waits_for, allJobs]);

  const incompletePreds = useMemo(
    () => predecessorsInfo.filter((p) => !p.isComplete),
    [predecessorsInfo]
  );

  if (!jobName) return null;

  const status = job?.status || 'Waiting';
  const group = job?.group || job?.folder || 'EOD-CORE';
  const isRunning = jobBucket(status) === 'running';
  const stateKey = jobState({ ...job, status });
  const isRunning = stateKey === 'running';
  const reason = waitingReason(job);
  const blockers = blockedBy(job);
  const allJobsByName = new Map((allJobs || []).map((j) => [j.name, j]));
  const showWaiting = (stateKey === 'waiting' || stateKey === 'planned') && (reason || blockers.length > 0);
  const resolvable = isResolvable({ ...job, status });
  const timing = timingText({ timing_mode: timingMode, npr_start_at: nprStartAt });

  const handleAction = async (action) => {
    setActionBusy(true);
    try {
      await onJobAction?.(jobName, action, job);
    } finally {
      setActionBusy(false);
    }
  };

  const handleRerunClick = async () => {
    if (incompletePreds.length === 0) {
      if (predecessorsInfo.length > 0) {
        toast.success(`Predecessors verified (${predecessorsInfo.length}/${predecessorsInfo.length} complete). Rerunning ${jobName}...`);
      }
      await handleAction('rerun');
      return;
    }

    // Predecessors are incomplete: open verification modal
    setPredModalOpen(true);
  };

  const handleRerunChain = async () => {
    setPredModalOpen(false);
    setActionBusy(true);
    try {
      // One request: the engine runs the incomplete prerequisites itself, then this job. Separate per-predecessor runs would overlap.
      await onJobAction?.(jobName, 'rerun', job);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setActionBusy(false);
    }
  };

  const openResolve = (outcome) => {
    setResolveOutcome(outcome);
    setResolveNote('');
    setResolveError('');
  };

  const closeResolve = () => {
    if (resolveBusy) return;
    setResolveOutcome(null);
  };

  const submitResolve = async () => {
    const noteError = resolveNoteError(resolveNote);
    if (noteError) {
      setResolveError(noteError);
      return;
    }
    setResolveBusy(true);
    setResolveError('');
    try {
      await svc.resolveJob(env, runId, jobName, resolveOutcome, resolveNote.trim());
      toast.success(
        `${jobName} marked as ${resolveOutcome === RESOLVE_SUCCESS ? 'succeeded' : 'failed'} (Run #${runId}).`,
      );
      setResolveOutcome(null);
      await onResolved?.();
    } catch (err) {
      setResolveError(errorText(err));
    } finally {
      setResolveBusy(false);
    }
  };

  const reloadLog = async () => {
    if (!env || !jobName) return;
    setLogLoading(true);
    setLogError(null);
    try {
      const text = await svc.getRunLog(env, runId || 'latest', jobName);
      setLogText(text || 'No log output captured for this job yet.');
    } catch (err) {
      setLogError(errorText(err));
    } finally {
      setLogLoading(false);
    }
  };

  const targetStr = job?.target
    ? (typeof job.target === 'object' ? (job.target.ok ? `${job.target.target_name} (${targetLabel(job.target)})` : job.target.message || 'Unmapped') : String(job.target))
    : '—';

  return (
    <>
      <div className="cr-drawer-backdrop" onClick={onClose} role="presentation">
        <div
          className={`cr-drawer ${isResizing ? 'is-resizing' : ''} ${isWide ? 'is-wide' : ''}`}
          style={{ width: `${drawerWidth}px` }}
          onClick={(e) => e.stopPropagation()}
          role="presentation"
        >
          {/* Left edge drag handle to resize drawer */}
          {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
          <div
            className="cr-drawer-resizer"
            onMouseDown={handleStartResize}
            title="Drag left/right to resize drawer"
            aria-label="Resize drawer handle"
          >
            <div className="cr-drawer-resizer-line" />
          </div>

          <header className="cr-drawer-header">
            <div className="cr-dh-title-col">
              <div className="cr-dh-type">JOB DETAILS</div>
              <h2 className="cr-dh-name">{jobName}</h2>
            </div>
            <div className="cr-dh-actions" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {onFocusScope && (
                <button
                  type="button"
                  className="cr-btn sm outline"
                  style={{ fontSize: '11px', padding: '3px 8px' }}
                  onClick={() => {
                    onFocusScope(jobName, group);
                    onClose();
                  }}
                  title="Switch Cockpit scope to this workflow folder"
                >
                  View Workflow
                </button>
              )}
              <button
                type="button"
                className="cr-drawer-close"
                onClick={onClose}
                aria-label="Close drawer"
              >
                <CockpitIcon name="i-x" className="sm" />
              </button>
            </div>
          </header>

          <div className="cr-drawer-meta-strip">
            <div className="cr-dms-left">
              <span className={`cr-status-badge ${badgeClass(status)}`}>
                {normalizeJobState(status).label}
              </span>
              <JobStateBadge job={{ ...job, status }} />
              <span className="cr-drawer-group-chip" style={{ borderLeftColor: getGroupColor(group) }}>
                {group}
              </span>
              <button
                type="button"
                className="cr-drawer-rerun-btn"
                onClick={handleRerunClick}
                disabled={actionBusy || !canRun}
                title={
                  canRun
                    ? 'Rerun this job (validates and checks all predecessors first)'
                    : 'You do not have permission to rerun jobs'
                }
              >
                <CockpitIcon name="i-refresh" className="xs" />
                <span>Rerun</span>
              </button>
            </div>
            {(job?.duration_seconds != null || job?.attempt_id) && (
              <div className="cr-dms-right">
                {job?.attempt_id && (
                  <span className="cr-drawer-dur-chip" title="Attempt ID of the latest attempt">
                    Attempt: <b className="mono">{job.attempt_id}</b>
                  </span>
                )}
                {job?.duration_seconds != null && (
                  <span className="cr-drawer-dur-chip">
                    Duration: <b>{job.duration_seconds}s</b>
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="cr-drawer-subtabs">
            <button
              type="button"
              className={`cr-drawer-subtab ${activeTab === 'details' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('details')}
            >
              Overview & Properties
            </button>
            <button
              type="button"
              className={`cr-drawer-subtab ${activeTab === 'log' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('log')}
            >
              Execution Log {isRunning ? '●' : ''}
            </button>
          </div>

          <div className="cr-drawer-body">
            {activeTab === 'details' ? (
              <div className="cr-drawer-section">
                {showWaiting && (
                  <section className="cr-drawer-waiting" aria-label="Why this job is waiting">
                    <div className="cr-drawer-waiting-title">
                      <Hourglass size={14} aria-hidden="true" />
                      {stateKey === 'waiting' ? 'Why it is waiting' : 'Not started yet'}
                    </div>
                    {reason && <p className="cr-drawer-waiting-reason">{reason}</p>}
                    {blockers.length > 0 && (
                      <>
                        <div className="cr-drawer-waiting-label">
                          {blockers.length === 1
                            ? 'Blocked by 1 job that has not succeeded yet:'
                            : `Blocked by ${blockers.length} jobs that have not succeeded yet:`}
                        </div>
                        <ul className="cr-drawer-blockers">
                          {blockers.map((b) => (
                            <li key={b} className="cr-drawer-blocker">
                              <span>{b}</span>
                              {allJobsByName.has(b) && <JobStateBadge job={allJobsByName.get(b)} size="xs" />}
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </section>
                )}

                {stateKey === 'unknown' && (
                  <section className="cr-drawer-waiting is-unknown" aria-label="Outcome unknown">
                    <div className="cr-drawer-waiting-title">
                      <HelpCircle size={14} aria-hidden="true" />
                      Outcome unknown — needs review
                    </div>
                    <p className="cr-drawer-waiting-reason">
                      {job?.error_message ||
                        'The last attempt ended but its result could not be confirmed. Jobs that need this one are held until a person checks the target server and resolves it.'}
                    </p>
                    {resolvable && canResolve && (
                      <div className="cr-drawer-resolve-actions">
                        <Button
                          variant="primary"
                          size="sm"
                          leadingIcon={CheckCircle2}
                          disabled={!runId}
                          title={runId ? 'Record that this attempt succeeded' : 'No run selected'}
                          onClick={() => openResolve(RESOLVE_SUCCESS)}
                        >
                          Mark Succeeded
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          leadingIcon={XCircle}
                          disabled={!runId}
                          title={runId ? 'Record that this attempt failed' : 'No run selected'}
                          onClick={() => openResolve(RESOLVE_FAILED)}
                        >
                          Mark Failed
                        </Button>
                      </div>
                    )}
                  </section>
                )}

                <div className="cr-drawer-grid">
                  <div className="cr-drawer-prop-row is-full-width">
                    <span className="cr-dp-k">Command</span>
                    <span className="cr-dp-v mono">{job?.command || '—'}</span>
                  </div>

                  {job?.executable && (
                    <div className="cr-drawer-prop-row is-full-width">
                      <span className="cr-dp-k">Runs As</span>
                      <span className="cr-dp-v mono">
                        {[job.executable, ...(job.args ?? [])].join(' ')}
                      </span>
                    </div>
                  )}

                  {job?.command_issues && job.command_issues.length > 0 && (
                    <div className="cr-drawer-prop-row is-full-width" style={{ color: 'var(--cr-st-failed)' }}>
                      <span className="cr-dp-k">Command Issues</span>
                      <span className="cr-dp-v">
                        {job.command_issues.map(([code, reason]) => `${code}: ${reason}`).join('; ')}
                      </span>
                    </div>
                  )}

                  <div className="cr-drawer-prop-row">
                    <span className="cr-dp-k">Target Server</span>
                    <span className="cr-dp-v mono">{targetStr}</span>
                  </div>

                  {job?.nodeid && (
                    <div className="cr-drawer-prop-row">
                      <span className="cr-dp-k">NODEID</span>
                      <span className="cr-dp-v mono">{job.nodeid}</span>
                    </div>
                  )}

                  <div className="cr-drawer-prop-row">
                    <span className="cr-dp-k">Schedule</span>
                    <span className="cr-dp-v">{job?.schedule || 'Run with workflow'}</span>
                  </div>

                  <div className="cr-drawer-prop-row">
                    <span className="cr-dp-k">Waits For</span>
                    <span className="cr-dp-v">
                      {job?.waits_for?.length
                        ? `${job.waits_for.join(', ')}${job.logic ? ` (${job.logic})` : ''}`
                        : (job?.predecessors?.length ? job.predecessors.join(', ') : 'None (Root)')}
                    </span>
                  </div>

                  <div className="cr-drawer-prop-row">
                    <span className="cr-dp-k">Produces</span>
                    <span className="cr-dp-v">
                      {job?.produces?.length
                        ? job.produces.join(', ')
                        : (job?.successors?.length ? job.successors.join(', ') : 'None')}
                    </span>
                  </div>

                  {job?.retries != null && (
                    <div className="cr-drawer-prop-row">
                      <span className="cr-dp-k">Retries</span>
                      <span className="cr-dp-v">{job.retries}</span>
                    </div>
                  )}

                  <div className="cr-drawer-prop-row">
                    <span className="cr-dp-k">Started At</span>
                    <span className="cr-dp-v mono">
                      {formatFullDateTime(job?.started_at, '–')}
                    </span>
                  </div>

                  <div className="cr-drawer-prop-row">
                    <span className="cr-dp-k">Ended At</span>
                    <span className="cr-dp-v mono">
                      {formatFullDateTime(job?.ended_at, '–')}
                    </span>
                  </div>

                  <div className="cr-drawer-prop-row">
                    <span className="cr-dp-k">Exit Code</span>
                    <span className="cr-dp-v mono">{job?.exit_code ?? '–'}</span>
                  </div>

                  <div className="cr-drawer-prop-row">
                    <span className="cr-dp-k">Attempt ID</span>
                    <span className="cr-dp-v mono">{job?.attempt_id || '–'}</span>
                  </div>

                  <div className="cr-drawer-prop-row">
                    <span className="cr-dp-k">Timing Mode</span>
                    <span className="cr-dp-v">{timing}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="cr-drawer-log-box">
                <div className="cr-log-toolbar">
                  <span className="cr-log-title">
                    {jobName} output {runId ? `(Run #${runId})` : ''}
                  </span>
                  <button
                    type="button"
                    className="cr-btn outline xs"
                    onClick={reloadLog}
                    disabled={logLoading}
                  >
                    {logLoading ? 'Loading…' : 'Refresh Log'}
                  </button>
                </div>
                {logError ? (
                  <div className="cr-log-error" role="alert">
                    {logError}
                  </div>
                ) : (
                  <pre className="cr-log-pre">
                    {logLoading && !logText ? 'Loading execution log…' : (logText || 'No log output captured for this job yet.')}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Predecessor Verification Modal ── */}
      <AdminModal
        isOpen={predModalOpen}
        onClose={() => setPredModalOpen(false)}
        title={`Predecessor Check: ${jobName}`}
        size="md"
        footer={
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', width: '100%' }}>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPredModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleRerunChain}
              isLoading={actionBusy}
            >
              Run with prerequisites
            </Button>
          </div>
        }
      >
        <div className="cr-pred-modal-body">
          <div className="cr-pred-alert">
            <AlertTriangle className="cr-pred-alert-icon" size={18} />
            <div className="cr-pred-alert-content">
              <div className="cr-pred-alert-title">Predecessor Dependencies Incomplete</div>
              <div className="cr-pred-alert-desc">
                <strong>{jobName}</strong> cannot safely execute because{' '}
                <strong>{incompletePreds.length}</strong> of its{' '}
                <strong>{predecessorsInfo.length}</strong> predecessor job(s) have not yet completed
                successfully.
              </div>
            </div>
          </div>

          <div className="cr-pred-table-wrap">
            <table className="cr-pred-table">
              <thead>
                <tr>
                  <th>Predecessor Job</th>
                  <th>Folder / Group</th>
                  <th>Status</th>
                  <th>Prerequisite</th>
                </tr>
              </thead>
              <tbody>
                {predecessorsInfo.map((p) => (
                  <tr key={p.name}>
                    <td className="cr-pred-job-name">{p.name}</td>
                    <td>{p.group}</td>
                    <td>
                      <span className={`cr-status-badge ${badgeClass(p.status)}`}>
                        {normalizeJobState(p.status).label}
                      </span>
                      <JobStateBadge job={p.job || { status: p.status }} />
                    </td>
                    <td>
                      {p.isComplete ? (
                        <span className="cr-pred-status-badge is-ok">
                          <CheckCircle2 size={12} /> Satisfied
                        </span>
                      ) : (
                        <span className="cr-pred-status-badge is-fail">
                          <XCircle size={12} /> Incomplete
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="cr-pred-help-text">
            The engine runs the incomplete prerequisites in dependency order, then <strong>{jobName}</strong>.
            Prerequisites that already succeeded in this run are not run again.
          </p>
        </div>
      </AdminModal>

      <AdminModal
        isOpen={Boolean(resolveOutcome)}
        onClose={closeResolve}
        title={`${resolveOutcome === RESOLVE_SUCCESS ? 'Mark Succeeded' : 'Mark Failed'}: ${jobName}`}
        size="md"
        footer={
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', width: '100%' }}>
            <Button variant="outline" size="sm" onClick={closeResolve} disabled={resolveBusy}>
              Cancel
            </Button>
            <Button
              variant={resolveOutcome === RESOLVE_SUCCESS ? 'primary' : 'danger'}
              size="sm"
              onClick={submitResolve}
              isLoading={resolveBusy}
            >
              {resolveOutcome === RESOLVE_SUCCESS ? 'Mark Succeeded' : 'Mark Failed'}
            </Button>
          </div>
        }
      >
        <div className="cr-resolve-body">
          <p className="cr-resolve-text">
            {resolveOutcome === RESOLVE_SUCCESS
              ? 'Jobs held behind this one will be released and continue.'
              : 'Jobs that need this one stay blocked, as after a failure.'}{' '}
            This can only be done once.
          </p>
          {job?.attempt_id && (
            <p className="cr-resolve-meta">
              Attempt <span className="mono">{job.attempt_id}</span>
              {runId ? ` · Run #${runId}` : ''}
            </p>
          )}
          <label className="cr-resolve-label" htmlFor="cr-resolve-note">
            What did you check on the target server?
          </label>
          <textarea
            id="cr-resolve-note"
            className="cr-resolve-note"
            rows={4}
            maxLength={1800}
            value={resolveNote}
            onChange={(e) => {
              setResolveNote(e.target.value);
              if (resolveError) setResolveError('');
            }}
            placeholder="e.g. Output file written and job log ends with exit 0"
            disabled={resolveBusy}
          />
          {resolveError && (
            <div className="cr-resolve-error" role="alert">
              {resolveError}
            </div>
          )}
        </div>
      </AdminModal>
    </>
  );
}

export default JobDetailDrawer;
