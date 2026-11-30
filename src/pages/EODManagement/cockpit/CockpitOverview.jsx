import React, { useState, useMemo } from 'react';
import { useScrollRange, ScrollRangeFooter } from './ScrollRange';
import {
  Check,
  Circle,
  Gauge,
  GitFork,
  Info,
  Layers,
  ListOrdered,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { CockpitIcon } from './IconSprite';
import { JobStateBadge } from './JobStateBadge';
import { overviewBucket, overviewCounts, overviewFilters, overviewJobs, runOnlyJobs } from './overviewModel';
import { trend, niceTicks, groupRows } from './rundashUtils';
import { getGroupColor } from './cockpitData';
import {
  formatClockTime,
  formatDuration,
  formatFullDateTime,
  secondsBetween,
} from '../scheduler/schedulerModel';

import { OverviewSkeleton } from './OverviewSkeleton';
import { StatusDistribution } from './StatusDistribution';
import { TrendTip } from './TrendTip';
import { RunRing } from './RunRing';
import { runSummary } from './runStatusModel';
import { jobBucket, normalizeJobState } from './cockpitUtils';
import { formatClockTime, formatFullDateTime } from '../scheduler/schedulerModel';
import { timingText } from './runWizardModel';

export function formatJobTarget(target, nodeid) {
  if (!target) return nodeid || '—';
  if (typeof target === 'string') return target;
  if (typeof target === 'object') {
    if (target.username && target.host) {
      return `${target.username}@${target.host}${target.port ? `:${target.port}` : ''}`;
    }
    if (target.target_name) return target.target_name;
    if (!target.ok) return target.message || target.code || 'Unmapped';
  }
  return nodeid || '—';
}

export function CockpitOverview({
  run,
  definition,
  folders,
  onSelectJob,
  onNavigateView,
  onStartRun,
  onCancelRun,
  onJobAction,
  onPlayJob,
  onAddJob,
  onEditJob,
  onDeleteJob,
  canRun = false,
  canEdit = false,
  isLoading = false,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [hoverBar, setHoverBar] = useState(null); // the bar of the trend chart under the pointer
  const showTip = (i, kind, e) => {
    const box = e.currentTarget.ownerSVGElement.getBoundingClientRect();
    setHoverBar({ i, kind, x: e.clientX - box.left, y: e.clientY - box.top, w: box.width });
  };

  // Combine definition & run jobs (Always called at top level)
  const allJobs = useMemo(() => {
    if (run?.jobs && run.jobs.length > 0) {
      // the jobs of a run carry the status; the command, target server, NODEID and schedule come from the workflow definition
      // (the run answer does not always repeat them), the same way the Workflow overview joins them
      const defMap = new Map();
      for (const dj of definition?.jobs || []) defMap.set(dj.name, dj);
      for (const f of folders || []) {
        for (const fj of f.jobs || []) defMap.set(fj.name, { ...(defMap.get(fj.name) || {}), ...fj });
      }
      return run.jobs.map((rj) => {
        const dj = defMap.get(rj.name);
        if (!dj) return rj;
        return {
          ...dj,
          ...rj,
          target: rj.target || dj.target,
          command: rj.command || dj.command,
          schedule: rj.schedule || dj.schedule,
          nodeid: rj.nodeid || dj.nodeid,
          sub_application: rj.sub_application || dj.sub_application,
          sub_app: rj.sub_app || dj.sub_app,
          predecessors: rj.predecessors?.length ? rj.predecessors : dj.predecessors || [],
        };
      });
    }
    if (definition?.jobs && definition.jobs.length > 0) return definition.jobs;
    return [];
  }, [run?.jobs, definition?.jobs, folders]);

  const counts = useMemo(() => {
    const jobs = allJobs;
    let done = 0;
    let failed = 0;
    let running = 0;
    let on_hold = 0;
    let waiting = 0;
    let skipped = 0;

    for (const j of jobs) {
      const b = jobBucket(j);
      if (b === 'done') done++;
      else if (b === 'failed') failed++;
      else if (b === 'running') running++;
      else if (b === 'hold') on_hold++;
      else if (b === 'skipped') skipped++;
      else waiting++;
    }
    return {
      total: jobs.length,
      done,
      failed,
      running,
      on_hold,
      waiting,
      skipped,
    };
  }, [allJobs]);

  const total = counts.total || allJobs.length || 0;
  const summary = runSummary({ counts, run, isReady: Boolean(run?.isReadyState) });
  const allJobs = useMemo(() => overviewJobs(definition?.jobs, run?.jobs), [run?.jobs, definition?.jobs]);

  const counts = useMemo(() => overviewCounts(allJobs), [allJobs]);
  const runCounts = useMemo(() => overviewCounts(runOnlyJobs(allJobs)), [allJobs]);

  const total = runCounts.total;
  const completed = runCounts.done;
  const isFinished = run?.status?.toLowerCase() === 'finished' || (total > 0 && completed === total);
  const pct = total ? (isFinished ? 100 : Math.min(99, Math.floor((completed / total) * 100))) : 0;
  const tr = trend(allJobs, run || {});

  // SVG Trend Bar Chart Calculations
  const W = 460;
  const H = 160;
  const P = { l: 30, r: 12, t: 14, b: 24 };
  const iw = W - P.l - P.r;
  const ih = H - P.t - P.b;

  const buckets = useMemo(() => {
    return tr.buckets && tr.buckets.length > 0 ? tr.buckets : [];
  }, [tr.buckets]);

  const totals = buckets.map((b) => (b.success || 0) + (b.failed || 0) + (b.running || 0));
  const maxInBuckets = Math.max(1, ...totals);
  const yTicks = niceTicks(Math.max(maxInBuckets, 15), 4);
  const topTick = yTicks[yTicks.length - 1] || 15;

  const bw = Math.max(4, Math.floor(iw / (buckets.length * 1.35)));
  const gap = Math.max(2, Math.floor((iw - bw * buckets.length) / Math.max(1, buckets.length - 1)));

  const timeLabels = useMemo(() => {
    if (!buckets || buckets.length === 0) return [];
    const count = Math.min(5, buckets.length);
    const step = (buckets.length - 1) / Math.max(1, count - 1);
    const labels = [];
    for (let i = 0; i < count; i++) {
      const bIndex = Math.min(buckets.length - 1, Math.round(i * step));
      const b = buckets[bIndex];
      if (!b || !b.from) continue;
      const d = new Date(b.from);
      const text = d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' });
      const x = P.l + bIndex * (bw + gap) + bw / 2;
      const anchor = i === 0 ? 'start' : i === count - 1 ? 'end' : 'middle';
      labels.push({ text, x, anchor });
    }
    return labels;
  }, [buckets, bw, gap, P.l]);

  // SVG Circular progress

  const appGroups = useMemo(() => {
    const jobDefMap = new Map();
    if (definition?.jobs) {
      for (const dj of definition.jobs) {
        jobDefMap.set(dj.name, dj);
      }
    }
    if (folders && folders.length) {
      for (const f of folders) {
        const folderName = f.folder || 'EOD-CORE';
        for (const fj of f.jobs || []) {
          const existing = jobDefMap.get(fj.name) || {};
          jobDefMap.set(fj.name, {
            ...existing,
            group: existing.group || folderName,
            folder: folderName,
          });
        }
      }
    }

    const inferGroup = (job) => {
      if (job.group) return job.group;
      if (job.folder) return job.folder;
      const def = jobDefMap.get(job.name);
      if (def?.group) return def.group;
      if (def?.folder) return def.folder;
      return 'REMOTE_EOD_DEMO';
    };

    if (allJobs && allJobs.length > 0) {
      return groupRows(allJobs, inferGroup);
    }
    return [];
  }, [allJobs, definition?.jobs, folders]);

  // Filtered Jobs for the Table
  const filteredJobs = useMemo(() => {
    return allJobs.filter((j) => {
      // 1. Status Filter
      if (statusFilter !== 'ALL') {
        const want = { DONE: 'done', FAILED: 'failed', RUNNING: 'running', HOLD: 'hold', WAITING: 'waiting', SKIPPED: 'skipped' }[
          statusFilter
        ];
        if (want && jobBucket(j) !== want) return false;
      }
      if (statusFilter !== 'ALL' && overviewBucket(j) !== statusFilter) return false;
      // 2. Search Query Filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = j.name?.toLowerCase().includes(q);
        const matchCmd = typeof j.command === 'string' && j.command.toLowerCase().includes(q);
        const targetStr = formatJobTarget(j.target, j.nodeid);
        const matchTarget = targetStr.toLowerCase().includes(q);
        const matchSchedule =
          typeof j.schedule === 'string' && j.schedule.toLowerCase().includes(q);
        if (!matchName && !matchCmd && !matchTarget && !matchSchedule) return false;
      }
      return true;
    });
  }, [allJobs, statusFilter, searchQuery]);

  const jobsRange = useScrollRange(filteredJobs.length, `${statusFilter}|${searchQuery}`);

  // Early returns can now happen safely AFTER all hooks have executed
  if (isLoading) {
    return <OverviewSkeleton label="Loading batch overview" canEdit={canEdit} />;
  }

  if (!run) {
    return (
      <div className="cr-overview-content" style={{ padding: '48px 16px', textAlign: 'center' }}>
        <div style={{ maxWidth: '440px', margin: '0 auto', color: 'var(--cr-text-muted)' }}>
          <CockpitIcon name="i-branch" className="xl" />
          <h2 style={{ fontSize: '18px', margin: '12px 0 6px', color: 'var(--cr-text)' }}>
            No Run Selected
          </h2>
          <p style={{ fontSize: '13px', lineHeight: 1.5 }}>
            There is no active run or selected past run for this environment. Start a run or select
            one from History to view execution progress.
          </p>
          {canRun && onStartRun && (
            <button
              type="button"
              className="cr-btn primary sm"
              style={{ marginTop: '16px' }}
              onClick={onStartRun}
            >
              Start a new run
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="cr-overview-content">
      {/* ── KPI Summary Row + Run All Now Button (Matching Image 1) ── */}
      <div className="cr-overview-kpi-row">
        <div className="cr-kpi-tile">
          <div className="cr-kpi-icon-box total">
            <Layers size={18} />
          </div>
          <div className="cr-kpi-text">
            <span className="cr-kpi-label">Total Jobs</span>
            <span className="cr-kpi-val">{counts.total}</span>
          </div>
        </div>

        <div className="cr-kpi-tile">
          <div className="cr-kpi-icon-box completed">
            <Check size={18} />
          </div>
          <div className="cr-kpi-text">
            <span className="cr-kpi-label">Completed</span>
            <span className="cr-kpi-val">{counts.done}</span>
          </div>
        </div>

        <div className="cr-kpi-tile">
          <div className="cr-kpi-icon-box failed">
            <X size={18} />
          </div>
          <div className="cr-kpi-text">
            <span className="cr-kpi-label">Failed</span>
            <span className="cr-kpi-val">{counts.failed}</span>
          </div>
        </div>

        <div className="cr-kpi-tile">
          <div className="cr-kpi-icon-box running">
            <Play size={18} fill="currentColor" />
          </div>
          <div className="cr-kpi-text">
            <span className="cr-kpi-label">Running</span>
            <span className="cr-kpi-val">{counts.running}</span>
          </div>
        </div>

        <div className="cr-kpi-tile">
          <div className="cr-kpi-icon-box hold">
            <Pause size={18} fill="currentColor" />
          </div>
          <div className="cr-kpi-text">
            <span className="cr-kpi-label">On Hold</span>
            <span className="cr-kpi-val">{counts.on_hold}</span>
          </div>
        </div>

        <div className="cr-kpi-tile">
          <div className="cr-kpi-icon-box waiting">
            <Circle size={18} />
          </div>
          <div className="cr-kpi-text">
            <span className="cr-kpi-label">Waiting</span>
            <span className="cr-kpi-val">{counts.waiting}</span>
          </div>
        </div>
      </div>

      {/* ── Middle Section: 3 Cards (Trend, Run Status, Application Status) ── */}
      <div className="cr-overview-middle-grid">
        {/* Panel 1: Job Status Trend */}
        <section className="cr-card cr-trend-card">
          <header className="cr-card-header">
            <div className="cr-card-header-left">
              <TrendingUp size={16} className="cr-card-icon-title" />
              <h3 className="cr-card-title">Job Status Trend</h3>
            </div>
          </header>
          <div className="cr-trend-chart-body">
            {run.isReadyState || buckets.length === 0 ? (
              <div
                style={{
                  height: '160px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--cr-text-muted)',
                  gap: '8px',
                }}
              >
                <CockpitIcon name="i-waiting" className="md" />
                <span style={{ fontSize: '12.5px' }}>
                  Workflow ready to run. Start execution to display real-time progress trend.
                </span>
              </div>
            ) : (
              <svg viewBox={`0 0 ${W} ${H}`} className="cr-trend-svg" preserveAspectRatio="none">
                {yTicks.map((val) => {
                  const y = P.t + ih - (val / topTick) * ih;
                  return (
                    <g key={val}>
                      <line x1={P.l} y1={y} x2={W - P.r} y2={y} className="cr-grid-line" />
                      <text x={P.l - 6} y={y + 3.5} className="cr-axis-label" textAnchor="end">
                        {val}
                      </text>
                    </g>
                  );
                })}

                {buckets.map((b, i) => {
                  const x = P.l + i * (bw + gap);
                  const successH = Math.max(0, Math.min(ih, ((b.success || 0) / topTick) * ih));
                  const failedH = Math.max(
                    0,
                    Math.min(ih - successH, ((b.failed || 0) / topTick) * ih),
                  );
                  const runningH = Math.max(
                    0,
                    Math.min(ih - successH - failedH, ((b.running || 0) / topTick) * ih),
                  );

                  const successY = Math.max(P.t, P.t + ih - successH);
                  const failedY = Math.max(P.t, successY - failedH);
                  const runningY = Math.max(P.t, failedY - runningH);

                  return (
                    <g key={i}>
                      {b.success > 0 && (
                        <rect
                          x={x}
                          y={successY}
                          width={bw}
                          height={successH}
                          rx="1.5"
                          className="cr-bar-success"
                          onMouseEnter={(e) => showTip(i, 'success', e)}
                          onMouseMove={(e) => showTip(i, 'success', e)}
                          onMouseLeave={() => setHoverBar(null)}
                        ></rect>
                      )}
                      {b.failed > 0 && (
                        <rect
                          x={x}
                          y={failedY}
                          width={bw}
                          height={failedH}
                          rx="1.5"
                          className="cr-bar-failed"
                          onMouseEnter={(e) => showTip(i, 'failed', e)}
                          onMouseMove={(e) => showTip(i, 'failed', e)}
                          onMouseLeave={() => setHoverBar(null)}
                        ></rect>
                      )}
                      {b.running > 0 && (
                        <rect
                          x={x}
                          y={runningY}
                          width={bw}
                          height={runningH}
                          rx="1.5"
                          className="cr-bar-running"
                          onMouseEnter={(e) => showTip(i, 'running', e)}
                          onMouseMove={(e) => showTip(i, 'running', e)}
                          onMouseLeave={() => setHoverBar(null)}
                        ></rect>
                      )}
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
              </svg>
            )}
            {hoverBar && buckets[hoverBar.i] ? (
              <TrendTip
                bucket={buckets[hoverBar.i]}
                kind={hoverBar.kind}
                x={hoverBar.x}
                y={hoverBar.y}
                width={hoverBar.w}
              />
            ) : null}
          </div>
          <footer className="cr-trend-legend">
            <span className="cr-leg-item">
              <i className="cr-leg-dot done" /> Completed
            </span>
            <span className="cr-leg-item">
              <i className="cr-leg-dot failed" /> Failed
            </span>
            <span className="cr-leg-item">
              <i className="cr-leg-dot running" /> Running
            </span>
          </footer>
        </section>

        {/* Panel 2: Run Status */}
        <section className="cr-card cr-run-status-card">
          <header className="cr-card-header">
            <div className="cr-card-header-left">
              <Gauge size={16} className="cr-card-icon-title" />
              <h3 className="cr-card-title">Run Status</h3>
            </div>
          </header>
          <div className="cr-run-status-body">
            <RunRing slices={summary.slices} pct={summary.pct} label={summary.label} />

            <div className="cr-rs-meta-list">
              <div className="cr-rs-row">
                <span className="cr-rs-key">Run</span>
                <span className="cr-rs-val bold">
                  {run.isReadyState
                    ? `NEW BATCH - ${String(run.environment || 'DEV').toUpperCase()}`
                    : `#${run.id}`}
                </span>
              </div>
              {!run.isReadyState && (
                <div className="cr-rs-row">
                  <span className="cr-rs-key">Timing</span>
                  <span className="cr-rs-val">{timingText(run)}</span>
                </div>
              )}
              <div className="cr-rs-row">
                <span className="cr-rs-key">Total Jobs</span>
                <span className="cr-rs-val bold">{total}</span>
              </div>
              <div className="cr-rs-row">
                <span className="cr-rs-key">Started</span>
                <span className="cr-rs-val">{formatClockTime(run.started_at || run.started)}</span>
              </div>
              <div className="cr-rs-row">
                <span className="cr-rs-key">Ended</span>
                <span className="cr-rs-val">{formatClockTime(run.ended_at || run.ended)}</span>
              </div>
              <div className="cr-rs-row">
                <span className="cr-rs-key">Duration</span>
                <span className="cr-rs-val">
                  {run.isReadyState
                    ? '—'
                    : run.took ||
                      formatDuration(
                        secondsBetween(run.started_at || run.started, run.ended_at || run.ended),
                      )}
                </span>
              </div>
            </div>
          </div>
          {/* {summary.outcome ? (
            <div className={`cr-rs-outcome is-${summary.outcome.tone}`} role="status">
              {summary.outcome.tone === 'failed' ? <X size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
              <span>{summary.outcome.text}</span>
            </div>
          ) : null} */}
          <StatusDistribution counts={counts} />
        </section>

        {/* Panel 3: Application Status */}
        <section className="cr-card cr-app-status-card">
          <header className="cr-card-header">
            <div className="cr-card-header-left">
              <GitFork size={16} className="cr-card-icon-title" />
              <h3 className="cr-card-title">Application Status</h3>
            </div>
          </header>
          <div className="cr-app-table-wrapper">
            <table className="cr-app-table">
              <thead>
                <tr>
                  <th>Group</th>
                  <th>Progress</th>
                  <th style={{ textAlign: 'right' }}>Jobs (S / F / R)</th>
                </tr>
              </thead>
              <tbody>
                {appGroups.length > 0 ? (
                  appGroups.map((row) => (
                    <tr key={row.group} className="cr-app-row">
                      <td className="cr-group-cell">
                        <span
                          className="cr-group-dot"
                          style={{ backgroundColor: getGroupColor(row.group) }}
                        />
                        <b>{row.group}</b>
                      </td>
                      <td>
                        <div className="cr-group-bar-wrap">
                          <div className="cr-group-bar-track">
                            <div
                              className="cr-group-bar-fill done"
                              style={{ width: `${row.pct}%` }}
                            />
                          </div>
                          <span className="cr-group-bar-pct">{row.pct}%</span>
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }} className="mono cr-jobs-sfr">
                        <span className="s-val ok">{row.ok}</span>
                        <span className="sfr-slash"> / </span>
                        <span className="f-val bad">{row.failed}</span>
                        <span className="sfr-slash"> / </span>
                        <span className="r-val warn">{row.running}</span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={3}
                      style={{
                        textAlign: 'center',
                        padding: '24px 8px',
                        color: 'var(--cr-text-muted)',
                      }}
                    >
                      No groups recorded for this batch.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* ── Bottom Section: Jobs Toolbar Above Table + Jobs Table Card ── */}
      <section className="cr-jobs-section">
        <header className="cr-jobs-panel-header">
          <div className="cr-jobs-panel-title-group">
            <ListOrdered size={18} className="cr-panel-icon" />
            <h3 className="cr-jobs-panel-title">Jobs ({counts.total})</h3>

            {/* Status Filter Buttons */}
            <div className="cr-jobs-status-filters" role="tablist">
              {[
                { id: 'ALL', label: 'All', count: counts.total },
                { id: 'DONE', label: 'Done', count: counts.done },
                { id: 'FAILED', label: 'Failed', count: counts.failed },
                { id: 'RUNNING', label: 'Running', count: counts.running },
                { id: 'HOLD', label: 'On Hold', count: counts.on_hold },
                { id: 'WAITING', label: 'Waiting', count: counts.waiting },
                ...(counts.skipped > 0
                  ? [{ id: 'SKIPPED', label: 'Skipped', count: counts.skipped }]
                  : []),
              ].map((f) => (
              {overviewFilters(counts).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`cr-jobs-filter-btn ${statusFilter === f.id ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter(f.id)}
                >
                  <span className="cr-jobs-filter-label">{f.label}</span>
                  <span className="cr-jobs-filter-badge">{f.count}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="cr-jobs-header-actions">
            <div className="cr-jobs-search-wrap eodsch-search-control">
              <Search size={14} className="cr-search-icon" />
              <input
                type="text"
                placeholder="Search jobs, commands or target..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="cr-jobs-search-input"
              />
              {searchQuery ? (
                <button
                  type="button"
                  className="cr-jobs-search-clear"
                  aria-label="Clear job search"
                  onClick={() => setSearchQuery('')}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            {canEdit && (
              <button type="button" className="cr-add-job-btn" onClick={onAddJob}>
                <Plus size={14} />
                <span>Add Job</span>
              </button>
            )}
          </div>
        </header>

        <div className="cr-jobs-panel">
          <div className="cr-jobs-table-wrap" ref={jobsRange.ref}>
            <table className="cr-jobs-table">
              <thead>
                <tr>
                  <th className="cr-job-info-col" aria-label="Details" />
                  <th>Job</th>
                  <th>Schedule</th>
                  <th>Waits</th>
                  <th>Target</th>
                  <th>Command</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredJobs.length > 0 ? (
                  filteredJobs.map((j) => (
                    <tr key={j.name} className="cr-job-row" onClick={() => onSelectJob(j.name)}>
                      <td className="cr-job-info-cell" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="cr-job-info-btn"
                          aria-label={`View job details for ${j.name}`}
                          title={`Click to view job details for ${j.name}`}
                          onClick={() => onSelectJob(j.name)}
                        >
                          <Info size={14} />
                        </button>
                      </td>
                      <td className="cr-job-name-cell">
                        <strong>{j.name}</strong>
                      </td>
                      <td className="cr-job-sched-cell">
                        {j.schedule || 'No planned time, days ALL'}
                      </td>
                      <td className="cr-job-waits-cell">
                        {j.waits_for?.length ?? j.predecessors?.length ?? j.waits ?? 0}
                      </td>
                      <td className="cr-job-target-cell">
                        <span className="cr-target-pill">
                          {formatJobTarget(j.target, j.nodeid)}
                        </span>
                      </td>
                      <td
                        className="cr-job-cmd-cell"
                        title={j.command || undefined}
                        data-tip-title="Command"
        <div className="cr-jobs-table-wrap" ref={jobsRange.ref}>
          <table className="cr-jobs-table">
            <thead>
              <tr>
                <th>Job</th>
                <th>Schedule</th>
                <th>Waits</th>
                <th>Target</th>
                <th>Command</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredJobs.length > 0 ? (
                filteredJobs.map((j) => (
                  <tr
                    key={j.name}
                    className="cr-job-row"
                    onClick={() => onSelectJob(j.name)}
                  >
                    <td className="cr-job-name-cell">
                      <strong>{j.name}</strong>
                    </td>
                    <td className="cr-job-sched-cell">
                      {j.schedule || 'No planned time, days ALL'}
                    </td>
                    <td className="cr-job-waits-cell">
                      {j.waits_for?.length ?? j.predecessors?.length ?? (j.waits ?? 0)}
                    </td>
                    <td className="cr-job-target-cell">
                      <span className="cr-target-pill">
                        {formatJobTarget(j.target, j.nodeid)}
                      </span>
                    </td>
                    <td className="cr-job-cmd-cell">
                      <code>{j.command || '—'}</code>
                    </td>
                    <td className="cr-job-status-cell">
                      <JobStateBadge job={j} />
                    </td>
                    <td className="cr-job-actions-cell" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="cr-action-icon-btn"
                        aria-label={`Run ${j.name}`}
                        title={`Run ${j.name}`}
                        onClick={() => (onPlayJob ? onPlayJob(j.name) : onJobAction?.(j.name, 'run', j))}
                      >
                        <Play size={13} />
                      </button>
                      <button
                        type="button"
                        className="cr-action-icon-btn edit"
                        aria-label={`Edit ${j.name}`}
                        title={`Edit ${j.name}`}
                        onClick={() => onEditJob?.(j)}
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        className="cr-action-icon-btn danger"
                        aria-label={`Delete ${j.name}`}
                        title={`Delete ${j.name}`}
                        onClick={() => onDeleteJob?.(j)}
                      >
                        <code>{j.command || '—'}</code>
                      </td>
                      <td className="cr-job-status-cell">
                        <span
                          className={`cr-job-status-pill bucket-${jobBucket(j)} state-${normalizeJobState(j).state}`}
                        >
                          {normalizeJobState(j).label}
                        </span>
                      </td>
                      <td className="cr-job-actions-cell" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="cr-action-icon-btn"
                          aria-label={`Run ${j.name}`}
                          title={
                            canRun ? `Run ${j.name}` : 'You do not have permission to run jobs'
                          }
                          disabled={!canRun}
                          onClick={() =>
                            onPlayJob ? onPlayJob(j.name) : onJobAction?.(j.name, 'run', j)
                          }
                        >
                          <Play size={13} />
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              className="cr-action-icon-btn edit"
                              aria-label={`Edit ${j.name}`}
                              title={`Edit ${j.name}`}
                              onClick={() => onEditJob?.(j)}
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="cr-action-icon-btn danger"
                              aria-label={`Delete ${j.name}`}
                              title={`Delete ${j.name}`}
                              onClick={() => onDeleteJob?.(j)}
                            >
                              <Trash2 size={13} />
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={8}
                      style={{
                        textAlign: 'center',
                        padding: '32px 16px',
                        color: 'var(--cr-text-muted)',
                      }}
                    >
                      No jobs match the selected filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <ScrollRangeFooter range={jobsRange} label="jobs" />
        </div>
      </section>
    </div>
  );
}

export default CockpitOverview;
