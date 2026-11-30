import { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  Clock,
  FolderTree,
  GitBranch,
  Layers,
  Link2,
  Maximize2,
  X,
} from 'lucide-react';
import Select from '@components/forms/Select/Select';
import { CockpitIcon } from './IconSprite';
import { StreamFlow } from './jobStream/StreamFlow';
import { buildJobStream } from './jobStream/controlmStream';
import { streamDataFromCockpit } from './jobStream/cockpitAdapter';
import {
  graphFromJobs,
  groupMessages,
  mergeFolderGraphs,
} from '../scheduler/schedulerModel';
import './CockpitFlowGraph.css';

import { jobBucket } from './cockpitUtils';
// Icon and colour group of each summary card, by its label; unknown labels fall back to Layers
const STAT_ICONS = {
  Workflows: { Icon: FolderTree, kind: 'workflows' },
  Jobs: { Icon: Layers, kind: 'jobs' },
  Dependencies: { Icon: GitBranch, kind: 'dependencies' },
  'Timed jobs': { Icon: Clock, kind: 'timed' },
  'External conditions': { Icon: Link2, kind: 'external' },
  Warnings: { Icon: AlertTriangle, kind: 'warn' },
  Errors: { Icon: AlertCircle, kind: 'bad' },
};
const STAT_ICON_FALLBACK = { Icon: Layers, kind: 'jobs' };

function Problems({ title, tone, messages, open }) {
  const groups = useMemo(() => groupMessages(messages), [messages]);
  if (!groups.length) return null;
  return (
    <details className={`eodw-problems eodw-problems-${tone}`} open={open}>
      <summary>
        <span className="eodw-problems-title">{title}</span>
        <span className="eodw-problems-count">{messages.length}</span>
      </summary>
      <ul>
        {groups.map((g) => (
          <li key={g.text}>
            {g.count > 1 ? <strong>{g.count} jobs: </strong> : null}
            {g.text}
            {g.where.length ? (
              <span className="eodw-muted">
                {' '}
                — {g.where.join(', ')}
                {g.count > g.where.length ? ', …' : ''}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Run and definition job names can differ in case, spacing or a folder prefix; match on the bare, upper-cased name. */
const jobKey = (name) =>
  String(name ?? '')
    .trim()
    .split('/')
    .pop()
    .trim()
    .toUpperCase();


/**
 * The Flow tab of the Control Run Cockpit. The graph is the SAME component as the Workflow tab (DependencyGraph), coloured by the status
 * of the run chosen in the Cockpit; this file only feeds it (workflow filter, search and status filter, follow) and keeps the Cockpit's
 * own selection bar and details drawer.
 */
export function CockpitFlow({
  definition,
  run,
  onSelectJob,
  selectedJob,
  onOpenDrawer,
  folders = [],
  initialFolder = null,
  onClearFolderFilter,
  stats = [],
  errors = [],
  onPlayJob = null,
  playBusyId = '',
  playBlockedReason = '',
  scope = null,
  onScopeChange = null,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState(null);
  const [followActive, setFollowActive] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const activeFolders = useMemo(
    () => (folders && folders.length > 0 ? folders : run?.folders) || [],
    [folders, run],
  );

  // The workflow definition with the live statuses of the chosen run laid over it, and every job's predecessors and successors.
  const allJobs = useMemo(() => {
    const runJobMap = new Map();
    for (const j of run?.jobs || []) {
      runJobMap.set(j.name, j);
      if (!runJobMap.has(jobKey(j.name))) runJobMap.set(jobKey(j.name), j);
    }
    const findRunJob = (name) => runJobMap.get(name) || runJobMap.get(jobKey(name));

    const predsMap = new Map();
    const succsMap = new Map();
    for (const f of activeFolders) {
      for (const e of f?.graph?.edges || []) {
        if (!predsMap.has(e.target)) predsMap.set(e.target, new Set());
        predsMap.get(e.target).add(e.source);
        if (!succsMap.has(e.source)) succsMap.set(e.source, new Set());
        succsMap.get(e.source).add(e.target);
      }
    }

    // Always show the full definition with run statuses overlaid; jobs only the run knows (dynamic or past runs) are added too.
    const defJobs = definition?.jobs || [];
    const defJobNames = new Set(defJobs.map((j) => j.name));
    const defJobKeys = new Set(defJobs.map((j) => jobKey(j.name)));
    const extraRunJobs = (run?.jobs || []).filter(
      (rj) => !defJobNames.has(rj.name) && !defJobKeys.has(jobKey(rj.name)),
    );
    const baseList = [...defJobs, ...extraRunJobs];
    const effectiveBase = baseList.length > 0 ? baseList : run?.jobs || [];

    const rawList = effectiveBase.map((dj) => {
      const rj = findRunJob(dj.name);
      return {
        ...dj,
        status: rj?.status || (run ? 'Waiting' : 'Idle'),
        started_at: rj?.started_at || dj.started_at || null,
        ended_at: rj?.ended_at || dj.ended_at || null,
        exit_code: rj?.exit_code ?? dj.exit_code ?? null,
        duration_seconds: rj?.duration_seconds ?? dj.duration_seconds,
        attempts: rj?.attempts || dj.attempts || [],
      };
    });

    for (const j of rawList) {
      if (!predsMap.has(j.name)) predsMap.set(j.name, new Set());
      for (const p of j.predecessors || []) predsMap.get(j.name).add(p);
      if (!succsMap.has(j.name)) succsMap.set(j.name, new Set());
      for (const s of j.successors || []) succsMap.get(j.name).add(s);
    }
    for (const [target, preds] of predsMap.entries()) {
      for (const p of preds) {
        if (!succsMap.has(p)) succsMap.set(p, new Set());
        succsMap.get(p).add(target);
      }
    }
    for (const [source, succs] of succsMap.entries()) {
      for (const s of succs) {
        if (!predsMap.has(s)) predsMap.set(s, new Set());
        predsMap.get(s).add(source);
      }
    }

    return rawList.map((j) => ({
      ...j,
      predecessors: Array.from(predsMap.get(j.name) || []),
      successors: Array.from(succsMap.get(j.name) || []),
    }));
  }, [definition, run, activeFolders]);

  // Sync folder with scope or initialFolder
  const scopeFolder = scope?.type === 'workflow' ? scope.folder : null;
  const [selectedFolder, setSelectedFolder] = useState(() => scopeFolder || initialFolder || 'ALL');

  useEffect(() => {
    if (scope) {
      if (scope.type === 'workflow' && scope.folder) {
        setSelectedFolder(scope.folder);
      } else if (scope.type === 'xml') {
        setSelectedFolder('ALL');
      }
    } else if (initialFolder) {
      setSelectedFolder(initialFolder);
    }
  }, [scope?.type, scope?.folder, initialFolder]);

  const handleFolderChange = (val) => {
    setSelectedFolder(val);
    if (onScopeChange) {
      if (val === 'ALL') {
        onScopeChange({ type: 'xml', folder: null, job: null });
      } else {
        onScopeChange({ type: 'workflow', folder: val, job: null });
      }
    }
  };

  const folderOptions = useMemo(() => {
    const list = [];
    const seen = new Set();
    for (const f of activeFolders) {
      const fName = f.folder || f.name;
      if (fName && !seen.has(fName)) {
        seen.add(fName);
        list.push(fName);
      }
    }
    for (const j of allJobs) {
      const jf = j.folder || j.group;
      if (jf && !seen.has(jf)) {
        seen.add(jf);
        list.push(jf);
      }
    }
    return list;
  }, [activeFolders, allJobs]);

  const isAll = !selectedFolder || selectedFolder === 'ALL';
  const jobs = useMemo(() => {
    if (isAll) return allJobs;
    const norm = String(selectedFolder).trim().toLowerCase();
    const filtered = allJobs.filter((j) => {
      const jf = String(j.folder || j.group || '').trim().toLowerCase();
      return jf === norm;
    });
    return filtered.length > 0 ? filtered : allJobs.filter((j) => (j.folder || j.group) === selectedFolder);
  }, [allJobs, selectedFolder, isAll]);

  // The graph of the Workflow tab: the review's own dependency graph per workflow; jobs that only the run knows are added from their predecessors.
  const graph = useMemo(() => {
    const norm = isAll ? '' : String(selectedFolder).trim().toLowerCase();
    const scoped = isAll
      ? activeFolders
      : activeFolders.filter((f) => {
          const fn = String(f.folder || f.name || '').trim().toLowerCase();
          return fn === norm || (f.folder || f.name) === selectedFolder;
        });
    let g;
    if (scoped.length === 1 && scoped[0].graph?.nodes?.length) g = scoped[0].graph;
    else if (scoped.length > 1) g = mergeFolderGraphs(scoped);
    else g = { nodes: [], edges: [] };

    if (!g.nodes.length) return graphFromJobs(jobs);
    const have = new Set(g.nodes.map((n) => n.id));
    const extra = jobs.filter((j) => !have.has(j.name));
    if (!extra.length) return g;
    const added = graphFromJobs(
      jobs.filter(
        (j) => !have.has(j.name) || extra.some((x) => (j.predecessors || []).includes(x.name)),
      ),
    );
    return {
      nodes: [...g.nodes, ...added.nodes.filter((n) => !have.has(n.id))],
      edges: [...g.edges, ...added.edges.filter((e) => !have.has(e.source) || !have.has(e.target))],
    };
  }, [activeFolders, selectedFolder, isAll, jobs]);

  // The same flow UI as the review dialog: folders and jobs, sequential and parallel steps, laid out by dependency.
  const [direction, setDirection] = useState('LR');
  const stream = useMemo(
    () => buildJobStream(streamDataFromCockpit(jobs, graph), { direction }),
    [jobs, graph, direction],
  );

  // Search and status chips fade the jobs that do not match
  const dimmed = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q && !statusFilter) return null;
    const out = new Set();
    for (const j of jobs) {
      const matchesSearch =
        !q ||
        j.name.toLowerCase().includes(q) ||
        String(j.command || '')
          .toLowerCase()
          .includes(q);
      const matchesStatus =
        !statusFilter ||
        ({ Skipped: 'skipped', Done: 'done', 'On hold': 'hold', Running: 'running', Failed: 'failed', Waiting: 'waiting' }[
          statusFilter
        ]
          ? jobBucket(j) ===
            { Skipped: 'skipped', Done: 'done', 'On hold': 'hold', Running: 'running', Failed: 'failed', Waiting: 'waiting' }[
              statusFilter
            ]
          : j.status === statusFilter);
      if (!(matchesSearch && matchesStatus)) out.add(j.name);
    }
    return out;
  }, [jobs, searchQuery, statusFilter]);

  const effectiveSelectedJob = selectedJob;

  useEffect(() => {
    if (!fullscreen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  // Follow mode: the selected job, else running job, else failed, else hold, else done
  const focalJob = useMemo(() => {
    if (!jobs.length) return null;
    return (
      (effectiveSelectedJob ? jobs.find((j) => j.name === effectiveSelectedJob) : null) ||
      jobs.find((j) => jobBucket(j) === 'running') ||
      jobs.find((j) => jobBucket(j) === 'failed') ||
      jobs.find((j) => jobBucket(j) === 'hold') ||
      jobs.find((j) => jobBucket(j) === 'done') ||
      jobs[0]
    );
  }, [jobs, effectiveSelectedJob]);

  const doneCount = jobs.filter((j) => jobBucket(j) === 'done').length;
  const holdCount = jobs.filter((j) => jobBucket(j) === 'hold').length;
  const skippedCount = jobs.filter((j) => jobBucket(j) === 'skipped').length;
  const runningCount = jobs.filter((j) => jobBucket(j) === 'running').length;
  const failedCount = jobs.filter((j) => jobBucket(j) === 'failed').length;

  if (!jobs.length && !allJobs.length) {
    return (
      <div
        className="cr-flow-container"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <div
          style={{
            textAlign: 'center',
            color: 'var(--cr-text-muted)',
            maxWidth: '440px',
            padding: '40px 16px',
          }}
        >
          <CockpitIcon name="i-branch" className="xl" />
          <h3 style={{ fontSize: '18px', margin: '14px 0 6px', color: 'var(--cr-text)' }}>
            No Workflow Definition
          </h3>
          <p style={{ fontSize: '13px', lineHeight: 1.5 }}>
            No batch jobs to display. Upload a Control-M XML file to view the DAG dependency graph
            and execute batch runs.
          </p>
        </div>
      </div>
    );
  }

  const chip = (label, icon, value, cls) => (
    <button
      type="button"
      className={`cr-fchip ${cls} ${statusFilter === label ? 'is-active' : ''}`}
      onClick={() => setStatusFilter(statusFilter === label ? null : label)}
    >
      <CockpitIcon name={icon} className="xs" /> {label} <b>{value}</b>
    </button>
  );

  const flowProps = {
    graph: stream,
    direction,
    selectedId: effectiveSelectedJob ? `job__${effectiveSelectedJob}` : null,
    onSelect: (id, node) => {
      const name = node?.data?.job?.name;
      if (!name || node.type !== 'jobNode') return;
      onSelectJob?.(name);
      if (onOpenDrawer) onOpenDrawer(name);
    },
    dimmed,
    followId: followActive ? focalJob?.name : null,
    onPlayJob,
    playBusyId,
    playBlockedReason,
  };

  return (
    <div className="cr-flow-container">
      {/* Summary cards and problems */}
      {stats && stats.length > 0 && (
        <div className="cr-flow-stats-header">
          <div className="eodw-stats">
            {stats.map(([label, value, tone]) => {
              const { Icon, kind } = STAT_ICONS[label] || STAT_ICON_FALLBACK;
              return (
                <div
                  key={label}
                  className="eodw-stat"
                  data-kind={kind}
                  data-tone={tone && value > 0 ? tone : undefined}
                >
                  <span className="eodw-stat-icon">
                    <Icon size={18} aria-hidden="true" />
                  </span>
                  <span className="eodw-stat-text">
                    <span className="eodw-stat-value">{value ?? 0}</span>
                    <span className="eodw-stat-label">{label}</span>
                  </span>
                </div>
              );
            })}
          </div>
          {errors && errors.length > 0 && (
            <Problems title="Problems to fix" tone="bad" messages={errors} open />
          )}
        </div>
      )}

      {/* Workflow filter, search, status chips, follow */}
      <div className="cr-flow-toolbar">
        <div className="cr-flow-search-box eodsch-search-control">
          <CockpitIcon name="i-search" className="sm" />
          <input
            type="search"
            className="cr-search-input"
            placeholder="Search anything: name, command..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        {scope?.type !== 'workflow' && scope?.type !== 'job' && folderOptions.length > 0 && (
          <div className="cr-flow-folder-select-wrap">
            <div className="cr-field-inline" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-secondary, var(--cr-text-muted))', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Workflow:
              </span>
              <Select
                value={selectedFolder || 'ALL'}
                onChange={(val) => handleFolderChange(val)}
                width="240px"
                className="cr-run-switch-select"
                placeholder="Select workflow…"
                options={[
                  { value: 'ALL', label: `All Workflows (${allJobs.length})` },
                  ...folderOptions.map((fName) => ({
                    value: fName,
                    label: `${fName} (${allJobs.filter((j) => (j.folder || j.group) === fName).length})`,
                  })),
                ]}
              />
            </div>
          </div>
        )}

        <div className="cr-flow-chips">
          {failedCount > 0 && chip('Failed', 'i-failed', failedCount, 'st-failed')}
          {runningCount > 0 && chip('Running', 'i-running', runningCount, 'st-running')}
          {chip('On hold', 'i-hold', holdCount, 'st-hold')}
          {chip('Skipped', 'i-skipped', skippedCount, 'st-skipped')}
          {chip('Done', 'i-done', doneCount, 'st-done')}
          <button
            type="button"
            className={`cr-fchip ${followActive ? 'is-active' : ''}`}
            onClick={() => setFollowActive((v) => !v)}
            title="Keep the view on the job that is running"
          >
            <CockpitIcon name="i-target" className="xs" /> Follow
          </button>
          <button
            type="button"
            className="cr-flow-btn"
            aria-pressed={direction === 'LR'}
            onClick={() => setDirection('LR')}
          >
            Horizontal
          </button>
          <button
            type="button"
            className="cr-flow-btn"
            aria-pressed={direction === 'TB'}
            onClick={() => setDirection('TB')}
          >
            Vertical
          </button>
          <button
            type="button"
            className="cr-flow-btn"
            onClick={() => setFullscreen(true)}
          >
            <Maximize2 size={12} aria-hidden="true" /> Full screen
          </button>
        </div>

        {(searchQuery.trim() || statusFilter) && (
          <div className="cr-flow-filter-indicator">
            <span className="cr-flow-filter-count">
              Showing {jobs.length - (dimmed ? dimmed.size : 0)} of {jobs.length} jobs
            </span>
            <button
              type="button"
              className="cr-flow-clear-btn"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter(null);
              }}
            >
              Clear filter
            </button>
          </div>
        )}
      </div>

      {/* The graph of the Workflow tab */}
      <div className="cr-rf-wrap">
        <StreamFlow {...flowProps} onFullscreen={() => setFullscreen(true)} />
      </div>

      {fullscreen
        ? createPortal(
            <div
              className="cr-flow-fs-overlay"
              role="dialog"
              aria-modal="true"
              aria-label="Workflow flow, full screen"
            >
              <div className="cr-flow-fs-shell">
                <div className="cr-flow-fs-head">
                  <div className="cr-flow-fs-title">
                    <strong>Workflow flow</strong>
                    <span>
                      {isAll ? 'All workflows' : selectedFolder} · {jobs.length} jobs
                    </span>
                  </div>
                  <button
                    type="button"
                    className="cr-flow-btn"
                    aria-pressed={direction === 'LR'}
                    onClick={() => setDirection('LR')}
                  >
                    Horizontal
                  </button>
                  <button
                    type="button"
                    className="cr-flow-btn"
                    aria-pressed={direction === 'TB'}
                    onClick={() => setDirection('TB')}
                  >
                    Vertical
                  </button>
                  <button
                    type="button"
                    className="cr-flow-btn"
                    onClick={() => setFullscreen(false)}
                    aria-label="Close full screen"
                  >
                    <X size={12} aria-hidden="true" /> Close
                  </button>
                </div>
                <div className="cr-flow-fs-body">
                  <StreamFlow {...flowProps} />
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* Selected job */}
    </div>
  );
}

export default CockpitFlow;
