import React, { useState, useRef, useMemo, useEffect } from 'react';
import { Clock, FileText, Loader2, Play, RefreshCw, Server, Upload, User } from 'lucide-react';
import { Button } from '@components/ui/Button/Button';
import Select from '@components/forms/Select/Select';
import { IconSprite, CockpitIcon } from './IconSprite';
import { CockpitOverview } from './CockpitOverview';
import { CockpitFlow } from './CockpitFlow';
import { CockpitTimeline } from './CockpitTimeline';
import { CockpitHistory } from './CockpitHistory';
import { JobDetailDrawer } from './JobDetailDrawer';
import { ScopeNavigator } from './ScopeNavigator';
import { SetupProgress } from './SetupProgress';
import { OverviewSkeleton } from './OverviewSkeleton';
import { WorkflowOverview } from './WorkflowOverview';
import { WorkflowHistoryTable } from './WorkflowHistoryTable';
import { StartRunModal } from './StartRunModal';
import { RunWorkflowsModal } from './RunWorkflowsModal';
import { PlayJobModal } from './PlayJobModal';
import { closure } from './layout';
import { refusalMessage } from './preflightModel';
import { WorkflowFilesModal } from '../scheduler/components/WorkflowFilesModal';
import { DeleteDialog } from '../scheduler/components/DeleteDialog';
import { JobFormModal } from '../scheduler/components/JobFormModal';
import { useAuth } from '@hooks/useAuth';
import { useToast } from '@hooks/useToast';
import { eodSchedulerService as svc, errorText } from '@services/eodSchedulerService';
import { usePolling, useResource } from '../scheduler/useResource';
import { groupMessages, formatClockTime, formatRunOptionTime } from '../scheduler/schedulerModel';
import {
  FAST_POLL_MS,
  IDLE_POLL_MS,
  findFreshRun,
  isNearScheduledFire as checkNearScheduledFire,
} from '../scheduler/scheduleSpec';

import { WorkflowReviewModal } from './jobStream/WorkflowReviewModal';
import { ServerMappingSection } from './jobStream/ServerMappingSection';
import { ImportReportModal } from './jobStream/ImportReportModal';
import { parseControlMJobs } from './jobStream/controlmStream';
import { importReportFromView } from './jobStream/backendImportReport';
import { checkExecutionPreflight, jobBucket, resolveCurrentRunId } from './cockpitUtils';
import '../scheduler/components/WorkflowPanel.css';
import './Cockpit.css';

const formatWhen = (value) => (value ? new Date(value).toLocaleString() : '—');

const SUB_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'flow', label: 'Flow' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'history', label: 'History' },
];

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

export function CockpitTab({
  env,
  onNavigateSection,
  focusRunId,
  openImportReport = false,
  onImportReportOpened,
} = {}) {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const fileInputRef = useRef(null);
  const [startingRun, setStartingRun] = useState(false); // the Run button's own loading state
  const [previewFile, setPreviewFile] = useState(null); // the XML being reviewed before it is imported
  const [revisitPreview, setRevisitPreview] = useState(false); // revisiting workflow preview from Import Report
  const [importReportState, setImportReportState] = useState(null); // post-upload import report (S2-41)
  const [approveError, setApproveError] = useState(''); // why Approve failed, shown inside the import report
  useEffect(() => {
    if (!importReportState) setApproveError('');
  }, [importReportState]);
  const [pendingImportReport, setPendingImportReport] = useState(false); // open Import Report modal after Upload & Validate
  const lastActiveRunIdRef = useRef(null);
  const lastFocusedRunIdRef = useRef(null);

  const [activeView, setActiveView] = useState('overview');
  const [selectedJobName, setSelectedJobName] = useState(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isRunPaused, setIsRunPaused] = useState(false);
  const [selectedRunId, setSelectedRunId] = useState('');
  const [isStartRunOpen, setIsStartRunOpen] = useState(false);
  const [startRunScope, setStartRunScope] = useState({
    folders: undefined,
    label: '',
    name: 'EOD Batch Run',
  });
  const [isRunPickerOpen, setIsRunPickerOpen] = useState(false);
  const [playJob, setPlayJob] = useState(null); // the job waiting for confirmation: { name, folder }
  const [playingJob, setPlayingJob] = useState(''); // the job whose chain is being started (blocks a second click)
  const [reviewed, setReviewed] = useState(false);
  const [switching, setSwitching] = useState(false); // another workflow file is being made active: the main pane shows a skeleton
  const [busy, setBusy] = useState(false);
  const [flowFolder, setFlowFolder] = useState(null);

  // 2-Tier Scope State: 'xml' | 'workflow'
  const [scope, setScope] = useState({
    type: 'xml',
    folder: null,
  });

  // Clear environment-specific state when switching environments so stale run IDs aren't retained
  useEffect(() => {
    setSelectedRunId('');
    setSelectedJobName(null);
    setScope({ type: 'xml', folder: null });
    lastActiveRunIdRef.current = null;
    lastFocusedRunIdRef.current = null;
    alignedFocusRef.current = '';
  }, [env]);

  const handleNavigateView = (view, folder = null) => {
    if (folder) {
      setFlowFolder(folder);
    }
    setActiveView(view);
  };

  const [filesOpen, setFilesOpen] = useState(false);
  const [jobModal, setJobModal] = useState(null);
  const [del, setDel] = useState(null);
  const [delBusy, setDelBusy] = useState(false);
  const [delError, setDelError] = useState('');

  const canUpload = hasPermission('EOD_SCHEDULER_UPLOAD');
  const canEdit = hasPermission('EOD_SCHEDULER_SETTINGS');
  const canExecute = hasPermission('EOD_SCHEDULER_EXECUTE');
  const canApprove = hasPermission('EOD_SCHEDULER_APPROVE');

  // Load real resources from backend
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  const wf = useResource(() => (env ? svc.getWorkflow(env) : Promise.resolve(null)), [env]);
  const view = wf.data;
  const def = useResource(
    () => (env ? svc.getCockpitDefinition(env) : Promise.resolve(null)),
    [env],
  );
  const runsList = useResource(
    () => (env ? svc.getCockpitRuns(env).catch(() => svc.listRuns(env)) : Promise.resolve([])),
    [env],
  );
  const schedules = useResource(
    () => (env ? svc.listSchedules(env).catch(() => []) : Promise.resolve([])),
    [env],
  );

  const runs = useMemo(() => {
    const list = runsList.data || [];
    return list.filter((r) => {
      if (!r) return false;
      const rEnv = r.environment || r.partition;
      return !rEnv || String(rEnv).trim().toUpperCase() === String(env).trim().toUpperCase();
    });
  }, [runsList.data, env]);

  // A newly created environment (no run yet, nothing approved): shows the first-run checklist and asks for the target servers
  // inside the import report. Environments that already ran or were approved are not touched.
  const isNewEnvSetup = !runsList.loading && !wf.loading && runs.length === 0 && !view?.approved;
  const setup = useResource(
    () => (env && isNewEnvSetup ? svc.listTargets(env) : Promise.resolve(null)),
    [env, isNewEnvSetup, view?.meta?.filename],
  );
  const setupTargets = setup.data?.targets ?? [];
  const setupNodeids = setup.data?.workflow_nodeids ?? [];
  const setupUnmapped = setupNodeids.filter((n) => !n.mapped).length;
  const mapNodeid = async (nodeid, targetId) => {
    try {
      await svc.setMapping(env, nodeid, targetId);
      await Promise.all([setup.reload(true), wf.reload(true)]);
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  // When focusRunId changes from parent (e.g. run triggered from any other tab), select it and switch to overview ONCE per focusRunId
  useEffect(() => {
    const fid = focusRunId && focusRunId !== 'current_workflow' ? String(focusRunId) : '';
    if (fid && String(lastFocusedRunIdRef.current) !== fid) {
      lastFocusedRunIdRef.current = fid;
      setSelectedRunId(fid);
      setActiveView('overview');
    }
  }, [focusRunId]);

  // Align workflow folder scope once the focused run is loaded in runsList (without re-forcing activeView)
  // Only once per focused run: `runs` is a new list at every refresh, and aligning each time put the page back on the Workflow
  // scope right after the user chose Whole XML File.
  const alignedFocusRef = useRef('');
  useEffect(() => {
    const fid = focusRunId && focusRunId !== 'current_workflow' ? String(focusRunId) : '';
    if (fid && alignedFocusRef.current !== fid) {
      const matchingRun = runs.find((r) => String(r.id || r.run_id) === fid);
      if (matchingRun?.folder) {
        alignedFocusRef.current = fid;
        setScope((prev) => (prev.folder ? prev : { type: 'workflow', folder: matchingRun.folder }));
      }
    }
  }, [focusRunId, runs]);

  const allFolderNames = useMemo(() => {
    const set = new Set();
    for (const f of view?.folders || []) {
      if (f.folder) set.add(f.folder.toUpperCase());
      if (f.name) set.add(f.name.toUpperCase());
    }
    for (const dj of def.data?.jobs || []) {
      if (dj.folder) set.add(dj.folder.toUpperCase());
      if (dj.group) set.add(dj.group.toUpperCase());
    }
    return set;
  }, [view?.folders, def.data?.jobs]);

  const jobToFolderMap = useMemo(() => {
    const map = new Map();
    for (const f of view?.folders || []) {
      const fn = f.folder || f.name || '';
      for (const j of f.jobs || []) {
        if (j.name) map.set(j.name.toUpperCase(), fn.toUpperCase());
      }
    }
    for (const dj of def.data?.jobs || []) {
      if (dj.name && (dj.folder || dj.group)) {
        map.set(dj.name.toUpperCase(), String(dj.folder || dj.group).toUpperCase());
      }
    }
    return map;
  }, [view?.folders, def.data?.jobs]);

  // Look across ALL environment runs for any actively running execution
  const activeRunningRun = runs.find((r) =>
    ['RUNNING', 'PAUSED', 'QUEUED'].includes(String(r.status || '').toUpperCase()),
  );

  // A run that started recently (within 60s), even if it already completed (e.g. short job finished in 2-3s)
  const freshRun = useMemo(() => findFreshRun(runs, Date.now()), [runs, tick]);

  // Active running run ALWAYS takes top priority for currentRunId
  const currentRunId = useMemo(
    () => resolveCurrentRunId({ activeRunningRun, selectedRunId, freshRun }),
    [activeRunningRun, selectedRunId, freshRun],
  );

  const filteredRuns = useMemo(() => {
    return runs.filter((r) => {
      if (!r) return false;
      const rid = String(r.id || r.run_id || '');
      const rFolder = String(r.folder || '')
        .trim()
        .toUpperCase();
      const rTargetJob = String(r.target_job || r.scope_job || '')
        .trim()
        .toUpperCase();
      const rScope = String(r.run_scope || '').toLowerCase();

      // If this run is actively running, fresh (started within 60s), or is currently selected/viewed,
      // keep it visible in filteredRuns so Cockpit can show it and the run picker keeps it
      const isRunLive = ['RUNNING', 'PAUSED', 'QUEUED'].includes(
        String(r.status || '').toUpperCase(),
      );
      const isCurrentSelected = String(currentRunId) === rid || String(selectedRunId) === rid;
      const startTs = new Date(r.started_at || r.started || 0).getTime();
      const isRecentlyStarted = startTs > 0 && Date.now() - startTs <= 60000;
      if (isRunLive || isCurrentSelected || isRecentlyStarted) {
        return true;
      }

      if (scope.type === 'xml') {
        // Must NOT be a targeted single-job run of a different XML
        if (
          rTargetJob &&
          jobToFolderMap.has(rTargetJob) &&
          !allFolderNames.has(jobToFolderMap.get(rTargetJob))
        )
          return false;
        // Keep all XML batch runs and all runs belonging to this XML's sub-workflows
        if (rScope === 'batch' || rScope === 'xml' || (!rFolder && !rTargetJob)) return true;
        if (rFolder && allFolderNames.has(rFolder)) return true;
        for (const kf of allFolderNames) {
          if (rid.toUpperCase().startsWith(`${kf}-`)) return true;
        }
        return true;
      }

      if (scope.type === 'workflow') {
        if (!scope.folder) return true;
        const targetF = scope.folder.trim().toUpperCase();
        // Targeted run of this specific workflow folder
        if (rFolder === targetF) return true;
        if (rid.toUpperCase().startsWith(`${targetF}-`)) return true;
        if (
          String(r.name || '')
            .toUpperCase()
            .includes(targetF)
        )
          return true;
        // Targeted run of a job inside this folder
        if (rTargetJob && jobToFolderMap.get(rTargetJob) === targetF) return true;
        // Targeted run of a DIFFERENT specific workflow folder
        if (rFolder && allFolderNames.has(rFolder) && rFolder !== targetF) return false;
        if (
          rTargetJob &&
          jobToFolderMap.has(rTargetJob) &&
          jobToFolderMap.get(rTargetJob) !== targetF
        )
          return false;
        for (const kf of allFolderNames) {
          if (kf !== targetF && rid.toUpperCase().startsWith(`${kf}-`)) return false;
        }
        // General batch run (runs all workflows in the XML)
        if (rScope === 'batch' || rScope === 'xml' || (!rFolder && !rTargetJob)) return true;
        return false;
      }

      return true;
    });
  }, [
    runs,
    scope.type,
    scope.folder,
    allFolderNames,
    jobToFolderMap,
    currentRunId,
    selectedRunId,
    tick,
  ]);

  // Whenever any run is actively running, auto-select it immediately and automatically show current run overview ONCE when it becomes active
  useEffect(() => {
    if (activeRunningRun) {
      const activeId = String(activeRunningRun.id || activeRunningRun.run_id || '');
      if (activeId && String(lastActiveRunIdRef.current) !== activeId) {
        lastActiveRunIdRef.current = activeId;
        setSelectedRunId(activeId);
        setActiveView('overview');
      }
    }
  }, [activeRunningRun]);

  // If no run is actively running, but a fresh run completed, select it if nothing else or current_workflow is selected
  useEffect(() => {
    if (!activeRunningRun && freshRun && (!selectedRunId || selectedRunId === 'current_workflow')) {
      const freshId = String(freshRun.id || freshRun.run_id || '');
      if (freshId) {
        setSelectedRunId(freshId);
        if (String(lastActiveRunIdRef.current) !== freshId) {
          lastActiveRunIdRef.current = freshId;
        }
      }
    }
  }, [activeRunningRun, freshRun, selectedRunId]);

  const isViewingCurrentWorkflow = currentRunId === 'current_workflow';

  // Synchronize selected run when scope changes
  useEffect(() => {
    if (selectedRunId && selectedRunId !== 'current_workflow') {
      const matches = filteredRuns.some((r) => String(r.id || r.run_id) === String(selectedRunId));
      if (!matches) {
        setSelectedRunId('current_workflow');
      }
    }
  }, [scope.type, scope.folder, filteredRuns, selectedRunId]);

  // Ensure scope folder points to a valid folder when in workflow scope
  useEffect(() => {
    if (scope.type === 'workflow') {
      const available = Array.from(allFolderNames);
      if (
        available.length > 0 &&
        (!scope.folder || !allFolderNames.has(scope.folder.toUpperCase()))
      ) {
        setScope((prev) => ({ ...prev, folder: available[0] }));
      }
    }
  }, [scope.type, scope.folder, allFolderNames]);

  const runDetail = useResource(
    () =>
      env && currentRunId && currentRunId !== 'current_workflow'
        ? svc.getCockpitRun(env, currentRunId).catch(() => svc.getRun(env, currentRunId))
        : Promise.resolve(null),
    [env, currentRunId],
  );

  const isRunningBatch =
    runDetail.data?.status === 'Running' || runDetail.data?.status === 'RUNNING';
  const isBackendPaused =
    runDetail.data?.status === 'Paused' || runDetail.data?.status === 'PAUSED';
  const isPaused = isRunPaused || isBackendPaused;
  const waitingForSlot = Boolean(
    runDetail.data?.waiting_for_slot ||
    (runDetail.data?.jobs || []).some((j) =>
      (j.error_message || '').includes('waiting for a free slot'),
    ),
  );
  const isRunActive = isRunningBatch || isPaused || waitingForSlot;
  const isOverviewLoading =
    runsList.loading ||
    (Boolean(currentRunId) && currentRunId !== 'current_workflow' && !runDetail.data);

  // Smart / Anticipation Polling (Expanded ±60s window + 90s post-save window):
  // Keep 20s idle poll by default. If any schedule is due within ±60s, fired within 60s,
  // created/updated within 90s, or a run is active/fresh (<=60s), ramp polling to 2s. Drop back to 20s once idle.
  const isNearScheduledFire = useMemo(
    () => checkNearScheduledFire(schedules.data || [], Date.now()),
    [schedules.data, tick],
  );

  const reloadSchedules = schedules.reload;
  const reloadRunsList = runsList.reload;

  useEffect(() => {
    const onWake = () => {
      reloadSchedules(true);
      reloadRunsList(true);
    };
    const onVisibilityChange = () => {
      if (!document.hidden) onWake();
    };
    window.addEventListener('eod-schedules-updated', onWake);
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('eod-schedules-updated', onWake);
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [reloadSchedules, reloadRunsList]);

  const anyRunLive = runs.some((r) =>
    ['RUNNING', 'PAUSED', 'QUEUED'].includes(String(r.status || '').toUpperCase()),
  );
  const shouldPollFast = anyRunLive || isRunActive || isNearScheduledFire || Boolean(freshRun);
  const smartPollMs = shouldPollFast ? FAST_POLL_MS : IDLE_POLL_MS;
  usePolling(() => runsList.reload(true), smartPollMs);
  usePolling(
    () => runDetail.reload(true),
    FAST_POLL_MS,
    !isViewingCurrentWorkflow && (isRunActive || shouldPollFast),
  );
  usePolling(() => schedules.reload(true), smartPollMs);
  usePolling(() => wf.reload(true), IDLE_POLL_MS, !busy);

  const files = view?.workflows ?? [];
  const running = (runsList.data ?? []).some(
    (r) => r.status === 'RUNNING' || r.status === 'Running',
  );
  const editHint = running ? 'A run is in progress in this environment' : undefined;

  const stats = useMemo(() => {
    if (scope.type === 'workflow' && scope.folder) {
      const normF = String(scope.folder).trim().toUpperCase();
      const folderObj = (view?.folders || []).find(
        (f) =>
          String(f.folder || f.name || '')
            .trim()
            .toUpperCase() === normF,
      );
      const folderJobs =
        folderObj?.jobs ||
        (view?.folders || [])
          .flatMap((f) => f.jobs || [])
          .filter(
            (j) =>
              String(j.folder || j.group || '')
                .trim()
                .toUpperCase() === normF,
          );
      const depCount = folderObj?.dependencies?.length || folderObj?.graph?.edges?.length || 0;
      const timedCount = folderJobs.filter((j) =>
        Boolean(j.schedule || (j.days && j.days !== 'ALL')),
      ).length;
      const extCondCount = folderJobs.reduce((acc, j) => acc + (j.waits_for?.length || 0), 0);
      const warnCount = folderObj?.warnings?.length ?? 0;
      const errCount = folderObj?.errors?.length ?? 0;
      return [
        ['Jobs', folderJobs.length, ''],
        ['Dependencies', depCount, ''],
        ['Timed jobs', timedCount, ''],
        ['External conditions', extCondCount, ''],
        ['Warnings', warnCount, 'warn'],
        ['Errors', errCount, 'bad'],
      ];
    }
    return [
      ['Workflows', view?.summary?.folders, ''],
      ['Jobs', view?.summary?.jobs, ''],
      ['Dependencies', view?.summary?.dependencies, ''],
      ['Timed jobs', view?.summary?.timed_jobs, ''],
      ['External conditions', view?.summary?.external_conditions, ''],
      ['Warnings', view?.summary?.warnings, 'warn'],
      ['Errors', view?.summary?.errors, 'bad'],
    ];
  }, [scope.type, scope.folder, view]);

  // Enrich definition jobs with rich validation/target info from wf.data.folders
  const enrichedDefinition = useMemo(() => {
    if (!def.data) return null;
    if (
      view?.partition &&
      String(view.partition).trim().toUpperCase() !== String(env).trim().toUpperCase()
    ) {
      return null;
    }
    const wfJobsMap = new Map();
    for (const f of view?.folders || []) {
      for (const j of f.jobs || []) {
        wfJobsMap.set(j.name, j);
      }
    }
    return {
      ...def.data,
      jobs: (def.data.jobs || []).map((dj) => {
        const wj = wfJobsMap.get(dj.name);
        return wj ? { ...dj, ...wj } : dj;
      }),
    };
  }, [def.data, view, env]);

  // Staged run representing the current/uploaded workflow ready for execution
  const stagedRun = useMemo(() => {
    if (!def.data && !view) return null;
    if (
      view?.partition &&
      String(view.partition).trim().toUpperCase() !== String(env).trim().toUpperCase()
    ) {
      return null;
    }
    const jobsList = enrichedDefinition?.jobs || [];
    return {
      id: 'READY',
      file_name: view?.meta?.filename || 'batch_workflow.xml',
      environment: env,
      status: 'Ready',
      isReadyState: true,
      started_at: null,
      ended_at: null,
      took: '—',
      counts: {
        total: jobsList.length,
        done: 0,
        failed: 0,
        running: 0,
        on_hold: 0,
        waiting: jobsList.length,
        skipped: 0,
        killed: 0,
        queued: 0,
      },
      options: { simulate_all: false },
      jobs: jobsList.map((j) => ({
        name: j.name,
        group: j.group || j.folder || 'EOD-CORE',
        folder: j.folder || j.group || 'EOD-CORE',
        level: j.level || 1,
        status: 'Waiting',
        action: 'run',
        attempt: 0,
        started_at: null,
        ended_at: null,
        exit_code: null,
        error_message: '',
        predecessors: j.predecessors || [],
        successors: j.successors || [],
        command: j.command,
        target: j.target,
        attempts: [],
      })),
      folders: view?.folders || [],
    };
  }, [def.data, view, enrichedDefinition, env]);

  // Strict environment isolation for active run
  const run = useMemo(() => {
    if (isViewingCurrentWorkflow) return stagedRun;
    const d = runDetail.data;
    if (!d) return null;
    const rEnv = d.environment || d.partition;
    if (rEnv && String(rEnv).trim().toUpperCase() !== String(env).trim().toUpperCase()) {
      return null;
    }
    return d;
  }, [isViewingCurrentWorkflow, stagedRun, runDetail.data, env]);

  // Folder-filtered run for Workflow-scoped timeline & overview
  const filteredWorkflowRun = useMemo(() => {
    if (!run) return null;
    if (scope.type !== 'workflow' || !scope.folder) return run;
    const targetF = String(scope.folder).trim().toUpperCase();
    const folderJobs = (run.jobs || []).filter(
      (j) =>
        String(j.group || j.folder || '')
          .trim()
          .toUpperCase() === targetF,
    );
    let done = 0,
      failed = 0,
      running = 0,
      on_hold = 0,
      waiting = 0,
      skipped = 0;
    const killed = 0; // a killed job is a failed one (see jobBucket)
    for (const j of folderJobs) {
      const b = jobBucket(j);
      if (b === 'done') done++;
      else if (b === 'failed') failed++;
      else if (b === 'running') running++;
      else if (b === 'hold') on_hold++;
      else if (b === 'skipped') skipped++;
      else waiting++;
    }
    const counts = {
      total: folderJobs.length,
      done,
      failed,
      running,
      on_hold,
      waiting,
      skipped,
      killed,
    };
    return {
      ...run,
      jobs: folderJobs,
      counts,
    };
  }, [run, scope.type, scope.folder]);

  // Server capacity and slot waiting info
  const serverCapacity =
    run?.server_capacity || runDetail.data?.server_capacity || def.data?.server_capacity;
  const waitingSlotMessage =
    run?.waiting_slot_message || runDetail.data?.waiting_slot_message || '';
  const waitingSlotJobs = run?.waiting_slot_jobs || runDetail.data?.waiting_slot_jobs || [];

  // Merged and enriched jobs with full predecessors/successors for cockpit operations
  const allCockpitJobs = useMemo(() => {
    const runJobsMap = new Map((run?.jobs || []).map((j) => [j.name, j]));
    const predsMap = new Map();
    const succsMap = new Map();

    // 1. Dependencies from folders
    for (const f of view?.folders || []) {
      for (const e of f.dependencies || []) {
        if (!e?.source || !e?.target) continue;
        if (!predsMap.has(e.target)) predsMap.set(e.target, new Set());
        predsMap.get(e.target).add(e.source);
        if (!succsMap.has(e.source)) succsMap.set(e.source, new Set());
        succsMap.get(e.source).add(e.target);
      }
    }

    // 2. Base jobs list
    let baseList = [];
    if (run?.jobs?.length) {
      baseList = run.jobs.map((j) => ({
        ...j,
        group: j.group || 'EOD-CORE',
        predecessors: j.predecessors || [],
        successors: j.successors || [],
      }));
    } else {
      const defJobs = enrichedDefinition?.jobs || def.data?.jobs || [];
      baseList = defJobs.map((dj) => {
        const rj = runJobsMap.get(dj.name);
        return {
          ...dj,
          group: dj.group || 'EOD-CORE',
          status: rj?.status || 'Waiting',
          started_at: rj?.started_at || null,
          ended_at: rj?.ended_at || null,
          exit_code: rj?.exit_code ?? null,
          duration_seconds: rj?.duration_seconds,
          predecessors: dj.predecessors || [],
          successors: dj.successors || [],
        };
      });
    }

    // 3. Merge explicit predecessors & successors from jobs
    for (const j of baseList) {
      if (!predsMap.has(j.name)) predsMap.set(j.name, new Set());
      for (const p of j.predecessors || []) predsMap.get(j.name).add(p);

      if (!succsMap.has(j.name)) succsMap.set(j.name, new Set());
      for (const s of j.successors || []) succsMap.get(j.name).add(s);
    }

    // 4. Bi-directional link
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

    return baseList.map((j) => {
      const rj = runJobsMap.get(j.name);
      return {
        ...j,
        status: rj?.status || j.status || 'Waiting',
        started_at: rj?.started_at || j.started_at,
        ended_at: rj?.ended_at || j.ended_at,
        exit_code: rj?.exit_code ?? j.exit_code,
        duration_seconds: rj?.duration_seconds ?? j.duration_seconds,
        state: rj?.state ?? j.state ?? '',
        waiting_reason: rj?.waiting_reason ?? j.waiting_reason ?? '',
        blocked_by: rj?.blocked_by ?? j.blocked_by ?? [],
        attempt_id: rj?.attempt_id ?? j.attempt_id ?? '',
        predecessors: Array.from(predsMap.get(j.name) || []),
        successors: Array.from(succsMap.get(j.name) || []),
      };
    });
  }, [run?.jobs, enrichedDefinition?.jobs, def.data?.jobs, view?.folders]);

  // Merge selected job properties from workflow definition + active run + enriched graph
  const selectedJobObj = useMemo(() => {
    if (!selectedJobName) return null;
    const fromAll = allCockpitJobs.find((j) => j.name === selectedJobName);
    let wfJob = null;
    for (const f of view?.folders || []) {
      const found = f.jobs?.find((j) => j.name === selectedJobName);
      if (found) {
        wfJob = found;
        break;
      }
    }
    const defJob = def.data?.jobs?.find((j) => j.name === selectedJobName);
    const runJob = run?.jobs?.find((j) => j.name === selectedJobName);
    return { ...defJob, ...wfJob, ...runJob, ...fromAll };
  }, [selectedJobName, view, def.data, run?.jobs, allCockpitJobs]);

  // Actions
  const guarded = async (fn, okMsg, onError) => {
    setBusy(true);
    try {
      const res = await fn();
      if (okMsg) toast.success(okMsg);
      return res;
    } catch (err) {
      if (onError) onError(errorText(err));
      else toast.error(errorText(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleUpload = async (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;

    const cleanName = (file.name || '').trim();

    // 1. Check if a file with the exact same name already exists in this environment
    const duplicateByName = files.find(
      (f) => (f.filename || '').trim().toLowerCase() === cleanName.toLowerCase(),
    );
    if (duplicateByName) {
      toast.error(
        `Workflow file "${cleanName}" already exists in this environment. Redundant file uploads are not accepted.`,
      );
      return;
    }

    // 2. Check if identical content (SHA-256) already exists in this environment
    try {
      const buffer = await file.arrayBuffer();
      const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const fileHash = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');

      const duplicateByHash = files.find(
        (f) => (f.sha256 || '').trim().toLowerCase() === fileHash.toLowerCase(),
      );
      if (duplicateByHash) {
        toast.error(
          `An identical workflow already exists as "${duplicateByHash.filename}". Duplicate files are not accepted.`,
        );
        return;
      }
    } catch {
      // Proceed if crypto digest unavailable
    }

    setPreviewFile(file);
  };

  /** Runs only after the XML was reviewed in the preview + import report wizard. Upload never auto-approves (S2-40). */
  const importUploaded = async (file) => {
    const done = await guarded(() => svc.uploadWorkflow(env, file));
    if (done) {
      setReviewed(false);
      if (done.uploaded?.active) {
        toast.success(`${file.name} uploaded and set as active workflow.`);
        setSelectedJobName(null);
        setSelectedRunId('current_workflow');
      } else {
        toast.success(`${file.name} stored. Choose it in "Workflow file" to view and run it.`);
      }
      await Promise.all([wf.reload(true), def.reload(true), runsList.reload(true)]);
      if (isNewEnvSetup && done.uploaded?.active !== false) {
        setPendingImportReport(true);
      }
    }
    return Boolean(done);
  };

  const activate = async (file) => {
    // its own loading state (not `busy`), so the Upload XML button does not spin and the main pane shows a skeleton instead
    setSwitching(true);
    try {
      const done = await svc.activateWorkflow(env, file.id);
      toast.success(`${file.filename} is now the active workflow.`);
      if (done) {
        setReviewed(false);
        setSelectedJobName(null);
        setSelectedRunId('current_workflow');
        await Promise.all([wf.reload(true), def.reload(true), runsList.reload(true)]);
      }
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSwitching(false);
    }
  };

  const suggestions = useMemo(() => {
    const all = (view?.folders ?? []).flatMap((f) => f.jobs || []);
    return {
      nodeids: [...new Set(all.map((j) => j.nodeid).filter(Boolean))].sort(),
      conditions: [
        ...new Set(all.flatMap((j) => [...(j.waits_for ?? []), ...(j.produces ?? [])])),
      ].sort(),
    };
  }, [view]);

  const saveJob = async (payload) => {
    const folderName = jobModal?.folder || view?.folders?.[0]?.folder || 'EOD-CORE';
    const workflowId = view?.meta?.id;
    if (jobModal?.mode === 'edit') {
      await svc.updateJob(env, workflowId, folderName, jobModal.job, payload);
      toast.success(`Job ${jobModal.job} saved.`);
    } else {
      await svc.addJob(env, workflowId, folderName, payload);
      toast.success(`Job ${payload.name} added.`);
    }
    setJobModal(null);
    await Promise.all([wf.reload(true), def.reload(true), runsList.reload(true)]);
  };

  const confirmDelete = async () => {
    if (!del) return;
    setDelBusy(true);
    setDelError('');
    const confirm = Boolean(del.info) || del.kind === 'folder';
    try {
      if (del.kind === 'file') {
        await svc.deleteWorkflow(env, del.file.id);
        toast.success(`${del.file.filename} deleted.`);
      } else if (del.kind === 'folder') {
        await svc.deleteFolder(env, view?.meta?.id, del.folder, {
          confirm,
          baseSha256: view?.meta?.sha256,
        });
        toast.success(`Workflow ${del.folder} deleted.`);
      } else if (del.kind === 'job') {
        await svc.deleteJob(env, view?.meta?.id, del.folder, del.job, {
          confirm,
          baseSha256: view?.meta?.sha256,
        });
        toast.success(`Job ${del.job} deleted. Review and approve the workflow again.`);
      }
      setDel(null);
      await Promise.all([wf.reload(true), def.reload(true), runsList.reload(true)]);
    } catch (err) {
      const data = err?.response?.data;
      if (data?.needs_confirm) setDel({ ...del, info: data });
      else setDelError(errorText(err));
    } finally {
      setDelBusy(false);
    }
  };

  const handleApprove = async () => {
    if (!view?.approval?.digest) return false;
    setApproveError('');
    const done = await guarded(
      () => svc.approve(env, view.approval.digest),
      'Approved. Batch is now permitted to execute.',
      setApproveError,
    );
    if (done) {
      setReviewed(false);
      await wf.reload(true);
    }
    return Boolean(done);
  };

  const buildCurrentImportReport = () => {
    const report = importReportFromView(view);
    return { filename: view.meta?.filename || 'workflow.xml', report };
  };

  const openCurrentImportReport = () => {
    if (!view?.loaded) return;
    setImportReportState(buildCurrentImportReport());
  };

  // The open report follows the workflow review: after a server is mapped or a setting is changed and the review reloaded,
  // the server errors in the report are the new ones, not the ones from when it was opened
  useEffect(() => {
    if (!view?.loaded) return;
    setImportReportState((prev) => (prev ? buildCurrentImportReport() : prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  useEffect(() => {
    if (!openImportReport || wf.loading) return;
    if (view?.loaded && !view?.approved) {
      setImportReportState(buildCurrentImportReport());
    }
    onImportReportOpened?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openImportReport, wf.loading, view?.loaded, view?.approved]);

  useEffect(() => {
    if (!pendingImportReport || wf.loading) return;
    if (view?.loaded) {
      setImportReportState(buildCurrentImportReport());
    }
    setPendingImportReport(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingImportReport, wf.loading, view]);

  const revisitPreviewData = useMemo(() => {
    if (!revisitPreview || !view?.loaded) return null;
    const jobs = (view.folders || []).flatMap((f) =>
      (f.jobs || []).map((j) => ({
        id: `job__${f.folder}__${j.name}`,
        name: j.name,
        tasktype: j.tasktype || 'Command',
        isFolder: false,
        folderPath: [f.folder],
        folder: f.folder,
        nodeid: j.nodeid || '',
        cyclic: Boolean(j.cyclic),
        critical: Boolean(j.critical),
        cmd: j.command || j.cmd || '',
        fromTime: j.from_time || j.fromTime || '',
        toTime: j.to_time || j.toTime || '',
        inConditions: (j.waits_for || []).map((name) => ({ name, sign: 'ADD' })),
        outConditions: (j.produces || []).map((name) => ({ name, sign: 'ADD', code: 'OK' })),
      })),
    );
    return { tableName: view.meta?.filename || '', dataCenter: '', jobs };
  }, [revisitPreview, view]);

  const validateExecutionPreflight = (selectedFolders = null) => {
    const res = checkExecutionPreflight(view, selectedFolders);
    if (!res.ok) {
      toast.error(res.message, res.duration ? { duration: res.duration } : undefined);
      return false;
    }
    return true;
  };

  // Ask the engine to start a run and follow it: the same path for "Run All Now", "Run Workflow" and the Play button of a job.
  // `okText` is the message shown when the engine accepted it (text, or a function of the engine's answer).
  // `onError(message)` also gets the refusal (a 400 `message` or the engine's answer), e.g. for the Start Run wizard to show it inline.
  const submitRun = async (body, okText, onError) => {
    const fail = (message) => {
      toast.error(message);
      onError?.(message);
    };
    setBusy(true);
    try {
      const { command_id: id } = await svc.runNow(env, body);
      let answer = null;
      for (let i = 0; i < 34; i += 1) {
        await new Promise((r) => setTimeout(r, 1000));
        answer = await svc.getCommand(env, id);
        if (!['PENDING', 'CLAIMED'].includes(answer.status)) break;
      }
      if (answer?.status === 'DONE') {
        toast.success(typeof okText === 'function' ? okText(answer) : okText);
        await runsList.reload(true);
        const newRunId = answer.result?.runs?.[0]?.run_id;
        const newRunFolder = answer.result?.runs?.[0]?.folder;
        if (newRunId) {
          setSelectedRunId(newRunId);
        }
        await runDetail.reload(true);
        setActiveView('overview');
        if (newRunId) {
          window.dispatchEvent(
            new CustomEvent('eod-run-triggered', {
              detail: { runId: newRunId, folder: newRunFolder, env },
            }),
          );
        }
        return true;
      }
      if (answer && !['PENDING', 'CLAIMED'].includes(answer.status)) {
        fail(answer.result?.message || `The engine answered ${answer.status}.`);
      } else {
        fail(
          'No engine answered within 30 seconds. Verify that an engine is serving this environment.',
        );
      }
    } catch (err) {
      fail(errorText(err));
    } finally {
      setBusy(false);
    }
    return false;
  };

  // Start a batch run. From the Start Run wizard it carries timing_mode, npr_start_at and business_date (NEXO S2-30).
  const handleStartRun = (options = {}, onError) => {
    if (!validateExecutionPreflight(options.folders)) {
      return false;
    }
    return submitRun(
      {
        allow_overlap: options.allow_overlap ?? false,
        // only these workflows (folders) of the active XML; without it the whole XML runs
        ...(options.folders?.length ? { folders: options.folders } : {}),
        name: options.name || 'EOD Batch Run',
        schedule_name: options.name || 'EOD Batch Run',
        ...(options.timing_mode ? { timing_mode: options.timing_mode } : {}),
        ...(options.npr_start_at ? { npr_start_at: options.npr_start_at } : {}),
        ...(options.business_date ? { business_date: options.business_date } : {}),
      },
      'The engine accepted and started the batch run.',
      onError,
    );
  };

  // "Run All Now" / "Run Workflow" open the Start Run wizard for the current scope instead of starting at once.
  const openStartRunWizard = () => {
    const folders = scope.type === 'workflow' && scope.folder ? [scope.folder] : undefined;
    if (!validateExecutionPreflight(folders)) return;
    setStartRunScope(
      folders
        ? { folders, label: `Workflow: ${scope.folder}`, name: `Workflow: ${scope.folder}` }
        : { folders: undefined, label: 'Whole XML (all workflows)', name: 'EOD Batch Run' },
    );
    setIsStartRunOpen(true);
  };

  // The run being viewed (a real one, not the staged workflow) is the one whose finished jobs Play may reuse; the engine checks it is from today.
  const reuseRunId =
    !isViewingCurrentWorkflow && currentRunId && run && !run.isReadyState
      ? String(currentRunId)
      : '';
  const succeededNames = new Set(
    (run?.jobs || []).filter((j) => j.status === 'Done').map((j) => j.name),
  );
  const playBlockedReason = !canExecute
    ? 'You do not have permission to run jobs'
    : isRunningBatch
      ? 'A run is in progress. Wait for it to finish or stop it first.'
      : '';

  // Play on one job: the engine runs it with the prerequisite jobs it needs (its own dependency rules), and nothing else.
  const requestPlay = (name) => {
    const j =
      allCockpitJobs.find((x) => x.name === name) ||
      (enrichedDefinition?.jobs || []).find((x) => x.name === name);
    setPlayJob({ name, folder: j?.folder || j?.group || scope.folder || '' });
  };
  const confirmPlay = async () => {
    if (!playJob || playingJob) return;
    if (!validateExecutionPreflight([playJob.folder])) return;
    setPlayingJob(playJob.name);
    const ok = await submitRun(
      {
        folders: [playJob.folder],
        job: playJob.name,
        name: `Job: ${playJob.name}`,
        allow_overlap: false,
        ...(reuseRunId ? { reuse_run: reuseRunId } : {}),
      },
      (answer) => {
        const r = answer.result?.runs?.[0];
        const reused = r?.reused?.length
          ? ` (${r.reused.join(', ')} already succeeded, not run again)`
          : '';
        return `Started ${playJob.name}: ${(r?.order || [playJob.name]).join(' → ')}${reused}`;
      },
    );
    setPlayingJob('');
    if (ok) setPlayJob(null);
  };

  const handleCancelRun = async () => {
    if (!currentRunId) return;
    setBusy(true);
    try {
      await svc.cancelRun(env, currentRunId);
      toast.success('Cancel requested. Running jobs are instructed to stop.');
      await Promise.all([runDetail.reload(true), runsList.reload(true)]);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePause = async () => {
    if (!currentRunId) return;
    const nextPaused = !isPaused;
    try {
      if (nextPaused) {
        await svc.pauseRun(env, currentRunId);
        setIsRunPaused(true);
        toast.success(`Run #${currentRunId} paused. Dispatch has been halted.`);
      } else {
        await svc.resumeRun(env, currentRunId);
        setIsRunPaused(false);
        toast.success(`Run #${currentRunId} resumed. Continuing batch execution.`);
      }
      await Promise.all([runDetail.reload(true), runsList.reload(true)]);
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const handleJobAction = async (jobName, action, jobObj) => {
    if (['skip', 'hold', 'release'].includes(String(action || '').toLowerCase())) {
      toast.info('Skip, hold, and release actions are disabled in the POC.');
      return;
    }

    let targetRunId = currentRunId;
    if (!targetRunId || targetRunId === 'current_workflow') {
      const candidate = activeRunningRun || runs[0];
      targetRunId = candidate?.id || candidate?.run_id;
    }

    if (action === 'run' || action === 'rerun') {
      const allJobs = enrichedDefinition?.jobs || run?.jobs || [];
      const jobMap = new Map(allJobs.map((j) => [j.name, j]));
      const jobFolder =
        jobObj?.folder ||
        jobObj?.group ||
        jobMap.get(jobName)?.folder ||
        jobMap.get(jobName)?.group ||
        (scope.type === 'workflow' ? scope.folder : '') ||
        '';

      if (!validateExecutionPreflight(jobFolder ? [jobFolder] : undefined)) {
        return;
      }

      // Check dependency predecessors
      const predsSet = closure(jobName, jobMap, 'predecessors');
      const preds = Array.from(predsSet);

      if (preds.length === 0) {
        toast.info(`Job "${jobName}" has no dependencies. Running directly.`);
      } else {
        toast.info(
          `Job "${jobName}" depends on ${preds.length} predecessor(s): ${preds.join(', ')}. Executing predecessors first...`,
        );
      }

      // If a batch run is currently active, rerun predecessors and target in that run
      if (isRunningBatch && targetRunId) {
        try {
          for (const p of preds) {
            await svc.cockpitJobAction(env, targetRunId, p, 'rerun');
          }
          await svc.cockpitJobAction(env, targetRunId, jobName, 'rerun');
          toast.success(
            `Execution triggered for "${jobName}" and its dependencies (Run #${targetRunId}).`,
          );
          await runDetail.reload(true);
        } catch (err) {
          toast.error(errorText(err));
        }
        return;
      }

      // If no run is currently active, start a single-job run (never the whole XML)
      await submitRun(
        {
          ...(jobFolder ? { folders: [jobFolder] } : {}),
          job: jobName,
          name: `Job: ${jobName}`,
          allow_overlap: false,
          ...(reuseRunId ? { reuse_run: reuseRunId } : {}),
        },
        `Started single-job run for ${jobName}.`,
      );
      return;
    }

    if (!targetRunId) {
      toast.error('No batch run found to execute job action.');
      return;
    }
    try {
      await svc.cockpitJobAction(env, targetRunId, jobName, action);
      toast.success(`Action '${action}' applied to ${jobName} (Run #${targetRunId}).`);
      if (selectedRunId === 'current_workflow') {
        setSelectedRunId(targetRunId);
      }
      await Promise.all([runDetail.reload(true), runsList.reload(true)]);
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const handleSelectRun = (runId) => {
    setSelectedRunId(runId);
    setSelectedJobName(null);
    if (runId && runId !== 'current_workflow') {
      const matchingRun = runs.find((r) => String(r.id || r.run_id) === String(runId));
      if (matchingRun?.folder && allFolderNames.has(matchingRun.folder.toUpperCase())) {
        setScope((prev) =>
          prev.type === 'workflow' && prev.folder === matchingRun.folder
            ? prev
            : { type: 'workflow', folder: matchingRun.folder },
        );
      }
    }
  };

  // The newest run of this environment, offered by the Timeline when the current workflow has not run yet
  const latestRunInfo = useMemo(() => {
    const r = runs[0];
    if (!r) return null;
    const started = r.started_at || r.started;
    return {
      id: r.id || r.run_id,
      status: r.status || '',
      when: started
        ? new Date(started).toLocaleString([], {
            hour12: false,
            dateStyle: 'medium',
            timeStyle: 'short',
          })
        : '',
    };
  }, [runs]);

  return (
    <div className="cr-cockpit">
      {/* ── Internal SVG Icon Sprites ── */}
      <IconSprite />

      {/* ── Unified File Header Card (Upload XML Section on Top) ── */}
      <div className="cr-unified-file-card">
        <div className="cr-ufc-left">
          <div className="cr-ufc-icon-box">
            <FileText size={20} className="cr-ufc-icon" />
          </div>
          <div className="cr-ufc-info">
            <div className="cr-ufc-title-row">
              <strong className="cr-ufc-filename">
                {view?.meta?.filename || 'No workflow uploaded'}
              </strong>
              {!view?.loaded && (
                <span
                  className="cr-ufc-badge"
                  style={{
                    backgroundColor: 'rgba(148, 163, 184, 0.15)',
                    color: 'var(--cr-text-muted, #94a3b8)',
                  }}
                >
                  Empty Environment
                </span>
              )}
              {view?.loaded && view?.approved === false && (
                <button
                  type="button"
                  className="cr-ufc-badge"
                  onClick={openCurrentImportReport}
                  style={{
                    backgroundColor: 'rgba(245, 158, 11, 0.15)',
                    color: '#b45309',
                    border: '1px solid rgba(245, 158, 11, 0.4)',
                    cursor: 'pointer',
                  }}
                >
                  Pending Approval · Import Report
                </button>
              )}
            </div>
            <div className="cr-ufc-meta">
              {view?.loaded ? (
                <>
                  <span>Uploaded by {view.meta?.uploaded_by || 'unknown'}</span>
                  <span className="cr-ufc-sep">|</span>
                  <span>{formatWhen(view.meta?.uploaded_at)}</span>
                </>
              ) : (
                <span>Upload a Control-M XML file to review jobs and start runs</span>
              )}
            </div>
          </div>
        </div>

        <div className="cr-ufc-right">
          {files.length > 0 && (
            <div className="cr-ufc-select-label" title={editHint}>
              <span className="cr-ufc-select-title">Workflow File</span>
              <Select
                value={String(files.find((f) => f.active)?.id ?? '')}
                disabled={busy || switching || !canEdit || running}
                width="260px"
                className="cr-ufc-dropdown cr-run-switch-select"
                placeholder="Select workflow file…"
                onChange={(val) => {
                  const file = files.find((f) => String(f.id) === String(val));
                  if (file && !file.active) activate(file);
                }}
                options={files.map((f) => ({
                  value: String(f.id),
                  label: `${f.filename}${f.active ? ' (Active)' : ''}`,
                }))}
              />
            </div>
          )}
          <Button
            variant="outline"
            size="sm"
            leadingIcon={FileText}
            className="cr-files-btn"
            onClick={() => setFilesOpen(true)}
          >
            Files ({files.length})
          </Button>
          <Button
            variant="ghost"
            size="sm"
            leadingIcon={RefreshCw}
            className="cr-refresh-btn"
            title="Refresh"
            data-native-tooltip="true"
            onClick={() => {
              wf.reload(true);
              def.reload(true);
              runsList.reload(true);
              runDetail.reload(true);
            }}
            aria-label="Reload"
          />
          {canUpload && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xml,text/xml,application/xml"
                hidden
                onChange={handleUpload}
                aria-label="Upload XML file"
              />
              {previewFile ? (
                <WorkflowReviewModal
                  file={previewFile}
                  onReject={() => setPreviewFile(null)}
                  onApprove={async () => {
                    const ok = await importUploaded(previewFile);
                    if (ok) setPreviewFile(null);
                    return ok;
                  }}
                />
              ) : null}
              <Button
                variant="outline"
                size="sm"
                leadingIcon={Upload}
                className="cr-upload-btn"
                isLoading={busy}
                onClick={() => fileInputRef.current?.click()}
              >
                Upload XML
              </Button>
            </>
          )}
        </div>
      </div>

      {isNewEnvSetup ? (
        <SetupProgress
          uploaded={Boolean(view?.loaded)}
          serversReady={setupTargets.length > 0 && setupUnmapped === 0}
          approved={Boolean(view?.approved)}
          unmapped={setupUnmapped}
          hasTargets={setupTargets.length > 0}
          canUpload={canUpload}
          uploading={busy}
          onUpload={() => fileInputRef.current?.click()}
          onReview={openCurrentImportReport}
          onConnect={() => onNavigateSection?.('targets')}
        />
      ) : null}

      {/* ── 3-Tier Scope Navigator, Subtabs & Main Pane (hidden when environment has no workflow files) ── */}
      {wf.loading || view?.loaded || files.length > 0 ? (
        <>
          <ScopeNavigator
            scope={scope}
            onChangeScope={setScope}
            folders={view?.folders || run?.folders || []}
            allJobs={allCockpitJobs}
            serverCapacity={serverCapacity}
            waitingForSlot={waitingForSlot}
            startedBy={run ? run.started_by || run.user || (!run.isReadyState ? '—' : null) : null}
            onOpenServersQueue={() => onNavigateSection?.('serversQueue')}
          />

          {/* ── Headings Section: Subtabs & Action Controls (Below Upload XML Section) ── */}
          <div className="cr-subtabs-bar">
            <div className="cr-subtabs-list" role="tablist">
              {SUB_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeView === tab.id}
                  className={`cr-subtab-btn ${activeView === tab.id ? 'is-active' : ''}`}
                  onClick={() => setActiveView(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              {/* RUN dropdown list (moved to the left of the action buttons) */}
              {run && (
                <div className="cr-run-switch-label">
                  <span>RUN</span>
                  <Select
                    value={String(currentRunId)}
                    onChange={(val) => handleSelectRun(val)}
                    width="310px"
                    className="cr-run-switch-select"
                    placeholder="Select run…"
                    options={[
                      {
                        value: 'current_workflow',
                        label: `★ Current Workflow · ${view?.meta?.filename || 'batch.xml'}${run.isReadyState ? ' (Active)' : ''}`,
                      },
                      ...filteredRuns.map((r) => {
                        const rid = String(r.id || r.run_id);
                        const rstat = r.status || 'Unknown';
                        const rstart = r.started_at || r.started;
                        const labelPrefix =
                          r.name && r.name !== 'EOD Batch Run' ? `${r.name} · ` : '';
                        return {
                          value: rid,
                          label: `${labelPrefix}#${rid} · ${rstat} · ${formatRunOptionTime(rstart)}`,
                        };
                      }),
                    ]}
                  />
                </div>
              )}

              {/* Action buttons (placed in the top right corner, aligned together) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {/* {isRunActive && canExecute && (
              <>
                <button
                  type="button"
                  className={`cr-btn sm ${isPaused ? 'primary' : 'outline'}`}
                  disabled={busy}
                  onClick={handleTogglePause}
                  title={isPaused ? 'Resume batch execution' : 'Pause batch execution'}
                >
                  <CockpitIcon name={isPaused ? 'i-play' : 'i-hold'} className="xs" />
                  <span>{isPaused ? 'Resume' : 'Pause'}</span>
                </button>

                <button
                  type="button"
                  className="cr-btn outline sm cr-btn-danger"
                  disabled={busy}
                  onClick={handleCancelRun}
                  title="Cancel batch run"
                >
                  Cancel Run
                </button>
              </>
            )} */}

                {/* Unified contextual Run button: Run All Now (Whole XML) or Run Workflow (Workflow Folder); both open the Start Run wizard */}
                <button
                  type="button"
                  className="cr-btn primary sm cr-btn-run-all"
                  data-native-tooltip="true"
                  disabled={busy || isRunningBatch || !canExecute || !view?.loaded}
                  onClick={openStartRunWizard}
                  title={
                    !canExecute
                      ? 'You do not have permission to execute runs'
                      : isRunningBatch
                        ? 'A batch run is currently in progress'
                        : !view?.loaded
                          ? 'Upload a workflow XML file first'
                          : scope.type === 'workflow' && scope.folder
                            ? `Choose the timing and run workflow "${scope.folder}"`
                            : 'Choose the timing and run the whole XML'
                  }
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    backgroundColor: '#006633',
                    border: '1px solid #006633',
                    color: '#ffffff',
                    fontWeight: 600,
                    borderRadius: '6px',
                    padding: '5px 12px',
                    cursor:
                      busy || isRunningBatch || !canExecute || !view?.loaded
                        ? 'not-allowed'
                        : 'pointer',
                    opacity: busy || isRunningBatch || !canExecute || !view?.loaded ? 0.6 : 1,
                  }}
                >
                  {startingRun ? (
                    <Loader2 size={13} className="cr-btn-spin" />
                  ) : (
                    <Play size={13} fill="currentColor" />
                  )}
                  <span>
                    {startingRun
                      ? 'Starting…'
                      : scope.type === 'workflow' && scope.folder
                        ? 'Run Workflow'
                        : 'Run All Now'}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* ── Waiting for Server Slot Banner ── */}
          {waitingForSlot && (
            <div
              className="cr-waiting-slot-banner"
              style={{
                margin: '0 16px 12px 16px',
                padding: '10px 14px',
                backgroundColor: '#fffbeb',
                border: '1px solid #fde68a',
                borderRadius: '8px',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                color: '#92400e',
                fontSize: '13px',
              }}
            >
              <Clock size={16} style={{ color: '#d97706', marginTop: '2px', flexShrink: 0 }} />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, color: '#b45309', marginBottom: '2px' }}>
                  Waiting for Target Server Slot
                </div>
                <div style={{ color: '#78350f', fontSize: '12px' }}>
                  {waitingSlotMessage ||
                    (serverCapacity?.primary_server
                      ? `${serverCapacity.primary_server.target_name} is currently at capacity (${serverCapacity.primary_server.in_use}/${serverCapacity.primary_server.limit} active jobs). Jobs will start automatically as slots free up.`
                      : 'Jobs are waiting for an available execution slot on the target server. They will resume automatically as soon as running jobs complete.')}
                </div>
              </div>
            </div>
          )}

          {/* ── Active View Body ── */}
          <main className="cr-main-pane">
            {busy && !startingRun && (
              <div className="cr-loading-overlay">
                <span className="cr-spinner" />
              </div>
            )}
            {switching ? (
              <div className="cr-switch-skeleton">
                <OverviewSkeleton label="Loading workflow file" canEdit={canEdit} />
              </div>
            ) : null}

            {activeView === 'overview' &&
              (scope.type === 'workflow' && scope.folder ? (
                <WorkflowOverview
                  env={env}
                  folderName={scope.folder}
                  run={filteredWorkflowRun}
                  definition={enrichedDefinition}
                  folders={run?.folders || view?.folders || []}
                  onSelectJob={(jName) => {
                    setSelectedJobName(jName);
                    setIsDrawerOpen(true);
                  }}
                  onJobAction={handleJobAction}
                  onPlayJob={requestPlay}
                  onAddJob={() =>
                    setJobModal({
                      mode: 'add',
                      job: null,
                      folder: scope.folder,
                    })
                  }
                  onEditJob={(j) =>
                    setJobModal({
                      mode: 'edit',
                      job: j.name,
                      folder: scope.folder,
                    })
                  }
                  onDeleteJob={(j) =>
                    setDel({
                      kind: 'job',
                      job: j.name,
                      folder: scope.folder,
                    })
                  }
                  canRun={canExecute}
                  canEdit={canEdit}
                  isLoading={isOverviewLoading}
                />
              ) : (
                <CockpitOverview
                  isLoading={isOverviewLoading}
                  run={run ? { ...run, status: isPaused ? 'Paused' : run.status } : null}
                  definition={enrichedDefinition}
                  folders={run?.folders || view?.folders || []}
                  onSelectJob={(name) => {
                    setSelectedJobName(name);
                    setIsDrawerOpen(true);
                  }}
                  onPlayJob={requestPlay}
                  onNavigateView={handleNavigateView}
                  onStartRun={openStartRunWizard}
                  onCancelRun={handleCancelRun}
                  onJobAction={handleJobAction}
                  onAddJob={() =>
                    setJobModal({
                      mode: 'add',
                      job: null,
                      folder: view?.folders?.[0]?.folder || 'EOD-CORE',
                    })
                  }
                  onEditJob={(j) =>
                    setJobModal({
                      mode: 'edit',
                      job: j.name,
                      folder: j.folder || j.group || view?.folders?.[0]?.folder || 'EOD-CORE',
                    })
                  }
                  onDeleteJob={(j) =>
                    setDel({
                      kind: 'job',
                      job: j.name,
                      folder: j.folder || j.group || view?.folders?.[0]?.folder || 'EOD-CORE',
                    })
                  }
                  canRun={canExecute}
                  canEdit={canEdit}
                />
              ))}

            {activeView === 'flow' && (
              <CockpitFlow
                definition={enrichedDefinition}
                run={run ? { ...run, status: isPaused ? 'Paused' : run.status } : null}
                selectedJob={selectedJobName}
                onSelectJob={(name) => {
                  setSelectedJobName(name);
                }}
                onOpenDrawer={(name) => {
                  setSelectedJobName(name);
                  setIsDrawerOpen(true);
                }}
                onCancelRun={handleCancelRun}
                isPaused={isPaused}
                onTogglePause={handleTogglePause}
                folders={run?.folders || view?.folders || []}
                scope={scope}
                onScopeChange={setScope}
                stats={stats}
                errors={view?.errors}
                onPlayJob={requestPlay}
                playBusyId={playingJob}
                playBlockedReason={playBlockedReason}
              />
            )}

            {activeView === 'timeline' && (
              <CockpitTimeline
                run={
                  scope.type === 'workflow'
                    ? filteredWorkflowRun
                    : run
                      ? { ...run, status: isPaused ? 'Paused' : run.status }
                      : null
                }
                definition={enrichedDefinition}
                selectedJob={selectedJobName}
                onSelectJob={(name) => {
                  setSelectedJobName(name);
                  setIsDrawerOpen(true);
                }}
                latestRun={latestRunInfo}
                onOpenRun={handleSelectRun}
              />
            )}

            {activeView === 'history' &&
              (scope.type === 'workflow' && scope.folder ? (
                <WorkflowHistoryTable
                  env={env}
                  folderName={scope.folder}
                  onSelectRun={(id) => {
                    handleSelectRun(id);
                    setActiveView('overview');
                  }}
                />
              ) : (
                <CockpitHistory
                  isLoading={runsList.loading}
                  onRefresh={() => runsList.reload()}
                  runs={filteredRuns}
                  currentRunId={currentRunId}
                  env={env}
                  onSelectRun={(id) => {
                    handleSelectRun(id);
                    setActiveView('overview');
                  }}
                />
              ))}
          </main>
        </>
      ) : null}

      {/* ── Slide-Out Job Detail Drawer ── */}
      {selectedJobName && isDrawerOpen && (
        <JobDetailDrawer
          jobName={selectedJobName}
          job={selectedJobObj}
          allJobs={allCockpitJobs}
          env={env}
          runId={
            currentRunId && currentRunId !== 'current_workflow'
              ? currentRunId
              : activeRunningRun?.id || runs[0]?.id || null
          }
          timingMode={run?.timing_mode}
          nprStartAt={run?.npr_start_at}
          canResolve={canExecute}
          onResolved={() => Promise.all([runDetail.reload(true), runsList.reload(true)])}
          onClose={() => setIsDrawerOpen(false)}
          onJobAction={handleJobAction}
          canRun={canExecute}
          onFocusScope={(jName, fName) => {
            if (fName) setScope({ type: 'workflow', folder: fName });
            setSelectedJobName(jName);
          }}
        />
      )}

      {/* ── Start Run Modal ── */}
      <StartRunModal
        isOpen={isStartRunOpen}
        onClose={() => setIsStartRunOpen(false)}
        onStart={async (body, onError) => {
          setStartingRun(true);
          try {
            return await handleStartRun(body, onError);
          } finally {
            setStartingRun(false);
          }
        }}
        env={env}
        folders={startRunScope.folders}
        scopeLabel={startRunScope.label}
        defaultName={startRunScope.name}
        filename={view?.meta?.filename}
      />

      {/* ── Run Workflow: choose which workflows of the active XML to run ── */}
      <RunWorkflowsModal
        isOpen={isRunPickerOpen}
        onClose={() => setIsRunPickerOpen(false)}
        onRun={handleStartRun}
        filename={view?.meta?.filename}
        defaultFolder={scope.type === 'workflow' ? scope.folder : null}
        workflows={(view?.folders || []).map((f) => ({
          name: f.folder,
          jobs: (f.jobs || []).length,
        }))}
      />

      {/* ── Play on a job: confirm which jobs the engine will run ── */}
      <PlayJobModal
        isOpen={Boolean(playJob)}
        env={env}
        job={playJob}
        workflowId={view?.meta?.id}
        reuseRun={reuseRunId}
        succeeded={succeededNames}
        busy={Boolean(playingJob)}
        onConfirm={confirmPlay}
        onClose={() => !playingJob && setPlayJob(null)}
      />

      {/* ── Add / Edit Job Modal ── */}
      {jobModal && (
        <JobFormModal
          isOpen={Boolean(jobModal)}
          onClose={() => setJobModal(null)}
          env={env}
          workflowId={view?.meta?.id}
          baseSha256={view?.meta?.sha256}
          folder={jobModal.folder || view?.folders?.[0]?.folder || 'EOD-CORE'}
          job={jobModal.job}
          mode={jobModal.mode}
          nodeids={suggestions.nodeids}
          conditions={suggestions.conditions}
          onSave={saveJob}
        />
      )}

      {/* ── Workflow Files Modal & Deletion Dialog ── */}
      <WorkflowFilesModal
        isOpen={filesOpen}
        onClose={() => setFilesOpen(false)}
        files={files}
        canManage={canEdit}
        canRun={canExecute}
        busy={busy}
        onActivate={activate}
        onDelete={(file) => {
          setFilesOpen(false);
          setDel({ kind: 'file', file });
        }}
      />
      <DeleteDialog
        state={del}
        busy={delBusy}
        error={delError}
        onClose={() => !delBusy && setDel(null)}
        onConfirm={confirmDelete}
      />
      {revisitPreview && revisitPreviewData ? (
        <WorkflowReviewModal
          initialData={revisitPreviewData}
          filename={view?.meta?.filename || 'workflow.xml'}
          onReject={() => setRevisitPreview(false)}
          onNext={() => {
            setRevisitPreview(false);
            openCurrentImportReport();
          }}
        />
      ) : null}
      {importReportState ? (
        <ImportReportModal
          filename={importReportState.filename}
          report={importReportState.report}
          canApprove={canApprove}
          isApproved={Boolean(view?.approved)}
          onApprove={handleApprove}
          approveError={approveError}
          onBackToPreview={() => {
            setImportReportState(null);
            setRevisitPreview(true);
          }}
          onFindingAction={(action) => {
            setImportReportState(null);
            onNavigateSection?.(action);
          }}
          approveBlockedReason={
            isNewEnvSetup && !view?.approved
              ? !setup.data
                ? 'Checking target server connections...'
                : setupTargets.length === 0
                  ? 'Add a target server and map the NODEIDs before approving.'
                  : setupUnmapped > 0
                    ? `${setupUnmapped} NODEID${setupUnmapped === 1 ? '' : 's'} not mapped to a target server yet.`
                    : ''
              : ''
          }
          extraSection={
            isNewEnvSetup && setup.data ? (
              <ServerMappingSection
                mapping={{
                  nodeids: setupNodeids,
                  targets: setupTargets,
                  mappings: setup.data.mappings ?? [],
                  canMap: hasPermission('EOD_SCHEDULER_TARGETS'),
                  onMap: mapNodeid,
                  onManage: () => onNavigateSection?.('targets'),
                }}
              />
            ) : null
          }
          onClose={() => setImportReportState(null)}
        />
      ) : null}
    </div>
  );
}

export default CockpitTab;
