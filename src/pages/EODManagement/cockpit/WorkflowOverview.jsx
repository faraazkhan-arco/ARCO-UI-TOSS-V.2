import { useState, useMemo } from 'react';
import { useScrollRange, ScrollRangeFooter } from './ScrollRange';
import {
  Check,
  Circle,
  Gauge,
  GitFork,
  Info,
  Layers,
  ListOrdered,
  Pencil,
  Play,
  Plus,
  Search,
  SkipForward,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { CockpitIcon } from './IconSprite';
import { trend, niceTicks } from './rundashUtils';
import { formatClockTime, formatDuration, secondsBetween } from '../scheduler/schedulerModel';

import { OverviewSkeleton } from './OverviewSkeleton';
import { JobTrendBarChart } from './JobTrendBarChart';
import { RunRing, RunStatusPills } from './RunRing';
import { runSummary } from './runStatusModel';
import { jobBucket } from './cockpitUtils';
import { JobStateBadge } from './JobStateBadge';
import { overviewBucket, overviewCounts, overviewFilters, overviewJobs, runOnlyJobs } from './overviewModel';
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

export function WorkflowOverview({
  folderName,
  run,
  definition,
  folders = [],
  onSelectJob,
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
  const [breakdownMode, setBreakdownMode] = useState('stages'); // 'stages' | 'targets' | 'subapps'

  // Combine definition & run jobs strictly belonging to this workflow folder
  const allJobs = useMemo(() => {
    const norm = String(folderName || '')
      .trim()
      .toUpperCase();
    const matchesFolder = (j) => {
      const jf = String(j.folder || j.group || '')
        .trim()
        .toUpperCase();
      return jf === norm;
    };

    // Pre-populate definition job details for this folder
    const defMap = new Map();
    if (definition?.jobs) {
      for (const dj of definition.jobs) {
        if (matchesFolder(dj)) {
          defMap.set(dj.name, dj);
        }
      }
    }
    if (folders && folders.length > 0) {
      const targetFolder = folders.find(
        (f) =>
          String(f.folder || f.name || '')
            .trim()
            .toUpperCase() === norm,
      );
      if (targetFolder?.jobs) {
        for (const fj of targetFolder.jobs) {
          const ex = defMap.get(fj.name) || {};
          defMap.set(fj.name, { ...ex, ...fj });
        }
      }
    }

    const definitionList = Array.from(defMap.values());
    if (run?.jobs && run.jobs.length > 0) {
      const filtered = run.jobs.filter(matchesFolder);
      const targetList = filtered.length > 0 ? filtered : run.jobs.every(matchesFolder) ? run.jobs : [];
      if (targetList.length > 0) return overviewJobs(definitionList, targetList);
    }

    return definitionList;
  }, [run?.jobs, definition?.jobs, folders, folderName]);

  // Counts: all jobs of this workflow, and only the jobs the run itself has (the ring counts those)
  const counts = useMemo(() => overviewCounts(allJobs), [allJobs]);
  const runCounts = useMemo(() => overviewCounts(runOnlyJobs(allJobs)), [allJobs]);

  const total = runCounts.total;

  // Real trend calculations for this workflow
  const isReady =
    !run || run.isReadyState || (!run.started_at && !allJobs.some((j) => j.started_at));

  const summary = runSummary({ counts: runCounts, run, isReady });

  // the run id without the workflow name in front of it (it is the same for every run of this workflow)
  const runIdText = (() => {
    const id = String(run?.id ?? '—');
    const prefix = `${folderName}-`;
    return id.toUpperCase().startsWith(prefix.toUpperCase()) ? id.slice(prefix.length) : id;
  })();

  const tr = useMemo(() => {
    if (isReady || !allJobs.length) {
      return { stepSeconds: 10, buckets: [] };
    }
    return trend(allJobs, run || {});
  }, [allJobs, run, isReady]);

  const buckets = useMemo(() => {
    return tr.buckets && tr.buckets.length > 0 ? tr.buckets : [];
  }, [tr.buckets]);

  // SVG Trend Bar Chart Calculations
  const W = 460;
  const H = 160;
  const P = { l: 30, r: 12, t: 14, b: 24 };
  const iw = W - P.l - P.r;
  const ih = H - P.t - P.b;

  const totals = buckets.map((b) => (b.success || 0) + (b.failed || 0) + (b.running || 0));
  const maxInBuckets = Math.max(1, ...totals);
  const yTicks = niceTicks(Math.max(maxInBuckets, 15), 4);
  const topTick = yTicks[yTicks.length - 1] || 15;

  const bw = Math.max(4, Math.floor(iw / (Math.max(1, buckets.length) * 1.35)));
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

  // Breakdown 1: Execution Stages / Levels (Topological DAG calculation)
  const stageGroups = useMemo(() => {
    const byName = new Map(allJobs.map((j) => [j.name, j]));
    const computedLevels = new Map();
    for (const j of allJobs) {
      if (j.level) {
        computedLevels.set(j.name, j.level);
      } else {
        const preds = (j.predecessors || j.waits_for || []).filter((p) => byName.has(p));
        if (preds.length === 0) computedLevels.set(j.name, 1);
      }
    }
    let changed = true;
    let iter = 0;
    while (changed && iter < 50) {
      changed = false;
      iter++;
      for (const j of allJobs) {
        if (!j.level) {
          const preds = (j.predecessors || j.waits_for || []).filter((p) => byName.has(p));
          if (preds.length > 0) {
            let maxP = 0;
            for (const p of preds) maxP = Math.max(maxP, computedLevels.get(p) || 0);
            const newL = maxP > 0 ? maxP + 1 : 1;
            if (computedLevels.get(j.name) !== newL) {
              computedLevels.set(j.name, newL);
              changed = true;
            }
          }
        }
      }
    }

    const map = new Map();
    for (const j of allJobs) {
      const lvl = computedLevels.get(j.name) || j.level || 1;
      const key = `Stage ${lvl}`;
      if (!map.has(key)) {
        map.set(key, {
          name: key,
          level: lvl,
          total: 0,
          ok: 0,
          failed: 0,
          running: 0,
          on_hold: 0,
          waiting: 0,
        });
      }
      const r = map.get(key);
      r.total++;
      const b = jobBucket(j);
      if (b === 'done') r.ok++;
      else if (b === 'failed') r.failed++;
      else if (b === 'running') r.running++;
      else if (b === 'hold') r.on_hold++;
      else r.waiting++;
    }

    return Array.from(map.values())
      .sort((a, b) => a.level - b.level)
      .map((r) => ({
        ...r,
        group: r.name,
        pct: r.total > 0 ? Math.round((r.ok / r.total) * 100) : 0,
      }));
  }, [allJobs]);

  // Breakdown 2: Target Servers
  const targetGroups = useMemo(() => {
    const map = new Map();
    for (const j of allJobs) {
      const tgt = formatJobTarget(j.target, j.nodeid);
      if (!map.has(tgt)) {
        map.set(tgt, {
          name: tgt,
          total: 0,
          ok: 0,
          failed: 0,
          running: 0,
          on_hold: 0,
          waiting: 0,
        });
      }
      const r = map.get(tgt);
      r.total++;
      const b = jobBucket(j);
      if (b === 'done') r.ok++;
      else if (b === 'failed') r.failed++;
      else if (b === 'running') r.running++;
      else if (b === 'hold') r.on_hold++;
      else r.waiting++;
    }

    return Array.from(map.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((r) => ({
        ...r,
        group: r.name,
        pct: r.total > 0 ? Math.round((r.ok / r.total) * 100) : 0,
      }));
  }, [allJobs]);

  // Breakdown 3: Sub-Applications (if defined in XML)
  const subAppGroups = useMemo(() => {
    const map = new Map();
    for (const j of allJobs) {
      const sub = j.sub_application || j.sub_app;
      if (!sub) continue;
      if (!map.has(sub)) {
        map.set(sub, {
          name: sub,
          total: 0,
          ok: 0,
          failed: 0,
          running: 0,
          on_hold: 0,
          waiting: 0,
        });
      }
      const r = map.get(sub);
      r.total++;
      const b = jobBucket(j);
      if (b === 'done') r.ok++;
      else if (b === 'failed') r.failed++;
      else if (b === 'running') r.running++;
      else if (b === 'hold') r.on_hold++;
      else r.waiting++;
    }

    return Array.from(map.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((r) => ({
        ...r,
        group: r.name,
        pct: r.total > 0 ? Math.round((r.ok / r.total) * 100) : 0,
      }));
  }, [allJobs]);

  const hasSubApps = subAppGroups.length > 0;

  // Active breakdown rows
  const activeBreakdownRows = useMemo(() => {
    if (breakdownMode === 'targets') return targetGroups;
    if (breakdownMode === 'subapps' && hasSubApps) return subAppGroups;
    return stageGroups;
  }, [breakdownMode, targetGroups, subAppGroups, stageGroups, hasSubApps]);

  // Filtered Jobs for the Table
  const filteredJobs = useMemo(() => {
    return allJobs.filter((j) => {
      // 1. Status Filter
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

  if (isLoading) {
    return <OverviewSkeleton label="Loading workflow overview" canEdit={canEdit} />;
  }

  return (
    <div className="cr-overview-content cr-overview-wrapper">
      {/* ── Bottom Section: Jobs Toolbar Above Table + Jobs Table Card ── */}
      <section className="cr-jobs-section">
        <header className="cr-jobs-panel-header">
          <div className="cr-jobs-panel-title-group">
            <ListOrdered size={18} className="cr-panel-icon" />
            <h3 className="cr-jobs-panel-title">Jobs ({counts.total})</h3>

            {/* Status Filter Buttons */}
            <div className="cr-jobs-status-filters" role="tablist">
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
                      >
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
                      No jobs in workflow {folderName} match the selected filter.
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

export default WorkflowOverview;
