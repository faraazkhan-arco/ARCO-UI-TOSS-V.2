import { refusalMessage } from './preflightModel.js';
/**
 * Pure helpers extracted from CockpitTab for run selection and execution preflight.
 * Kept React-free so component and unit tests can exercise the exact production logic.
 */

const formatList = (items, max = 4) => {
  if (items.length <= max) return items.join(', ');
  const visible = items.slice(0, max);
  const remaining = items.length - max;
  return `${visible.join(', ')} +${remaining} more`;
};

/**
 * Determine which run ID the Cockpit should display.
 * Active running run takes top priority, then explicit user selection, then fresh run, then current_workflow.
 */
export function resolveCurrentRunId({ activeRunningRun, selectedRunId, freshRun }) {
  if (activeRunningRun) {
    return activeRunningRun.id || activeRunningRun.run_id || '';
  }
  if (selectedRunId && selectedRunId !== 'current_workflow') {
    return selectedRunId;
  }
  if (freshRun) {
    return freshRun.id || freshRun.run_id || '';
  }
  return selectedRunId || 'current_workflow';
}

/**
 * Validate whether the active workflow is approved, mapped, reachable, and error-free before execution.
 * Returns `{ ok: true }` or `{ ok: false, message: string, duration?: number }`.
 */
export function checkExecutionPreflight(view, selectedFolders = null) {
  if (!view?.loaded) {
    return {
      ok: false,
      message: 'No workflow uploaded. Please upload a workflow XML file first.',
    };
  }

  if (view.approved === false) {
    return {
      ok: false,
      message:
        'Cannot execute workflow: This workflow has not been approved yet. Please review the import report and approve it first.',
      duration: 7000,
    };
  }

  let foldersToCheck = view?.folders ?? [];
  if (selectedFolders && selectedFolders.length > 0) {
    foldersToCheck = foldersToCheck.filter((f) => selectedFolders.includes(f.folder));
  }

  const allJobs = foldersToCheck.flatMap((f) => f.jobs || []);
  if (!allJobs.length) {
    return {
      ok: false,
      message: 'No jobs found in the active workflow.',
    };
  }

  const allWorkflowNodeIds = [...new Set(allJobs.map((j) => j.nodeid).filter(Boolean))];
  const isMultiServerWorkflow = allWorkflowNodeIds.length > 1;

  const isJobUnmapped = (j) =>
    !j.target ||
    j.target.code === 'UNMAPPED_NODEID' ||
    j.target.code === 'NO_TARGET_FOR_NODEID' ||
    String(j.target?.target_name || '').toLowerCase() === 'unmapped';

  const unmappedJobs = allJobs.filter(isJobUnmapped);

  if (unmappedJobs.length > 0) {
    const missingNodeIds = [
      ...new Set(unmappedJobs.map((j) => j.nodeid || 'unassigned').filter(Boolean)),
    ];

    if (isMultiServerWorkflow && missingNodeIds.length > 1) {
      const isAllMissing = missingNodeIds.length === allWorkflowNodeIds.length;
      return {
        ok: false,
        duration: 7000,
        message: isAllMissing
          ? `Cannot execute workflow: This workflow requires multiple target servers. ${missingNodeIds.length} Node IDs (${formatList(missingNodeIds)}) are unmapped. Please add the target servers and map each Node ID in Environment Settings.`
          : `Cannot execute workflow: This workflow requires multiple target servers, but ${missingNodeIds.length} Node IDs (${formatList(missingNodeIds)}) are still unmapped. Please add and map the remaining target servers in Environment Settings.`,
      };
    }

    if (isMultiServerWorkflow && missingNodeIds.length === 1) {
      return {
        ok: false,
        duration: 7000,
        message: `Cannot execute workflow: Node ID "${missingNodeIds[0]}" is not mapped to any target server. Please add/host its target server and map this Node ID in Environment Settings.`,
      };
    }

    const nodeText = missingNodeIds.length > 0 ? ` "${missingNodeIds[0]}"` : '';
    return {
      ok: false,
      duration: 7000,
      message: `Cannot execute workflow: Target server is not mapped for Node ID${nodeText}. Please add/host a target server and map the Node ID in Environment Settings first.`,
    };
  }

  const unreachableJobs = allJobs.filter((j) => j.target && j.target.ok === false);
  if (unreachableJobs.length > 0) {
    const failedTargets = [
      ...new Set(
        unreachableJobs.map(
          (j) =>
            `${j.target?.target_name || j.nodeid || j.name} (${j.target?.code || 'UNREACHABLE'})`,
        ),
      ),
    ];

    if (failedTargets.length > 1) {
      return {
        ok: false,
        duration: 7000,
        message: `Cannot execute workflow: Target servers for ${failedTargets.length} nodes failed connection checks: ${formatList(failedTargets)}. Please verify host address, port, credentials, and SSH keys in Environment Settings.`,
      };
    }

    const singleJob = unreachableJobs[0];
    return {
      ok: false,
      duration: 7000,
      message: `Cannot execute workflow: Target server for Node ID "${singleJob.nodeid || singleJob.name}" is not reachable (${singleJob.target?.code || 'UNREACHABLE'}). Please verify host, port, and credentials in Environment Settings.`,
    };
  }

  const refusal = refusalMessage(allJobs);
  if (refusal) {
    return { ok: false, duration: 9000, message: refusal };
  }

  if (view?.errors?.length > 0) {
    const relevantError =
      (selectedFolders && view.errors.find((err) => selectedFolders.some((f) => err.includes(f)))) ||
      view.errors[0];
    return {
      ok: false,
      duration: 7000,
      message: `Cannot execute workflow: ${relevantError}`,
    };
  }

  return { ok: true };
}

/**
 * Canonical job execution states:
 *   planned, waiting (+reason), running, succeeded, failed, unknown, cancelled, skipped
 * Separate states `ready`, `excluded`, `bypassed` are kept as `separateState` (and `rawState`) and mapped
 * to `waiting` (ready) / `skipped` (excluded, bypassed) in `state` for now.
 */
const BUCKET_OF_STATE = {
  planned: 'waiting',
  waiting: 'waiting',
  unknown: 'waiting',
  running: 'running',
  succeeded: 'done',
  failed: 'failed',
  cancelled: 'skipped',
  skipped: 'skipped',
};

export function normalizeJobState(jobOrStatus) {
  const result = mapJobState(jobOrStatus);
  // `state` is what the UI groups and counts by; `separateState` keeps ready / excluded / bypassed as their own states
  // so they can get their own look later without touching the callers
  const separate = ['ready', 'excluded', 'bypassed'].includes(result.rawState) ? result.rawState : result.state;
  // `bucket` is the group a job is counted in: done, failed, running, hold, waiting, skipped (an on-hold job is a waiting one with
  // the reason "On hold", but it has its own count on the Overview)
  const bucket = ['on hold', 'on_hold', 'hold'].includes(result.rawState) ? 'hold' : BUCKET_OF_STATE[result.state];
  return { ...result, separateState: separate, bucket };
}

/** The group a job (or a status text) is counted in: 'done' | 'failed' | 'running' | 'hold' | 'waiting' | 'skipped'. */
export const jobBucket = (jobOrStatus) => normalizeJobState(jobOrStatus).bucket;

function mapJobState(jobOrStatus) {
  const isObj = jobOrStatus && typeof jobOrStatus === 'object';
  const raw = String(isObj ? jobOrStatus.status || '' : jobOrStatus || '')
    .trim()
    .toLowerCase();
  let reason = isObj
    ? String(jobOrStatus.waiting_reason || jobOrStatus.wait_reason || jobOrStatus.reason || '').trim()
    : '';
  if (!reason && isObj && /waiting for a free slot/i.test(String(jobOrStatus.error_message || ''))) {
    reason = 'No free slot';
  }

  if (!raw) {
    return { state: 'planned', rawState: 'planned', reason: '', label: 'Planned', tone: 'neutral', miniMapColor: '#94a3b8' };
  }

  if (['planned', 'idle', 'scheduled'].includes(raw)) {
    return { state: 'planned', rawState: raw || 'planned', reason: '', label: 'Planned', tone: 'neutral', miniMapColor: '#94a3b8' };
  }
  if (['running', 'active'].includes(raw)) {
    return { state: 'running', rawState: raw, reason: '', label: 'Running', tone: 'info', miniMapColor: 'var(--c-info, #2563eb)' };
  }
  if (['succeeded', 'success', 'done', 'finished', 'ok', 'complete', 'completed'].includes(raw)) {
    return { state: 'succeeded', rawState: raw, reason: '', label: 'Succeeded', tone: 'success', miniMapColor: 'var(--c-success, #059669)' };
  }
  if (['failed', 'error', 'notok', 'killed', 'aborted', 'timed_out', 'timed out', 'timed-out'].includes(raw)) {
    return { state: 'failed', rawState: raw, reason: '', label: 'Failed', tone: 'danger', miniMapColor: 'var(--c-danger, #dc2626)' };
  }
  if (['cancelled', 'canceled'].includes(raw)) {
    return { state: 'cancelled', rawState: raw, reason: '', label: 'Cancelled', tone: 'neutral', miniMapColor: '#cbd5e1' };
  }
  if (['skipped', 'skip', 'off', 'ignored', 'excluded', 'bypassed'].includes(raw)) {
    return { state: 'skipped', rawState: raw, reason: '', label: 'Skipped', tone: 'neutral', miniMapColor: '#cbd5e1' };
  }
  if (['on hold', 'on_hold', 'hold'].includes(raw)) {
    return { state: 'waiting', rawState: raw, reason: reason || 'On hold', label: 'On hold', tone: 'warning', miniMapColor: 'var(--c-warning, #d97706)' };
  }
  if (['waiting', 'queued', 'pending', 'submitted', 'ready'].includes(raw)) {
    return {
      state: 'waiting',
      rawState: raw,
      reason,
      label: reason ? `Waiting (${reason})` : 'Waiting',
      tone: 'neutral',
      miniMapColor: '#94a3b8',
    };
  }
  if (raw === 'unknown') {
    return { state: 'unknown', rawState: 'unknown', reason: '', label: 'Unknown', tone: 'neutral', miniMapColor: '#94a3b8' };
  }
  return { state: 'unknown', rawState: raw || 'unknown', reason: '', label: String(isObj ? jobOrStatus.status : jobOrStatus), tone: 'neutral', miniMapColor: '#94a3b8' };
}
