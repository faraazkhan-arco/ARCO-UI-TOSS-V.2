import { Component, useEffect, useMemo, useState, useRef } from 'react';
import { Calendar, Gauge, Plus, Server } from 'lucide-react';
import { Button } from '@components/ui/Button/Button';
import { AdminModal } from '@components/ui/AdminModal/AdminModal';
import Select from '@components/forms/Select/Select';
// import { Toggle } from '@components/ui/Toggle/Toggle';
import { useAuth } from '@hooks/useAuth';
import { useToast } from '@hooks/useToast';
import { eodSchedulerService as svc, errorText } from '@services/eodSchedulerService';
import { engineNotice, environmentLabel, isEnvironmentCode } from './schedulerModel';
import { usePolling, useResource } from './useResource';
import { RunsPanel } from './components/RunsPanel';
import { EnvironmentPanel } from './components/EnvironmentPanel';
import { CockpitTab } from '../cockpit/CockpitTab';
// import { ServersQueueTab } from '../cockpit/ServersQueueTab';
import { WorkflowPanel } from './components/WorkflowPanel';
import { SchedulesNewSection } from '../components/SchedulesNewSection';
import { PageSkeleton } from './components/SchedulerSkeletons';

import './SchedulerTab.css';

// The old "Schedule" section (SchedulePanel) is intentionally removed: it was
// commented out of this list, so it could never render. Restore the import,
// the entry below and the render line if it is needed again.
const SECTIONS = [
  { key: 'cockpit', label: 'Control Run Cockpit', Icon: Gauge },
  { key: 'schedule', label: 'Schedule', Icon: Calendar },
  // target servers and settings are one tab; the old 'settings' key is kept as an alias that opens it at the settings
  { key: 'targets', label: 'Environment', Icon: Server },
  // { key: 'serversQueue', label: 'Servers & Queue', Icon: Layers },
];
const SECTION_ALIAS = { settings: 'targets' };
const STORAGE_KEY = 'toss.eodScheduler.environment';
const SECTION_STORAGE_KEY = 'toss.eodScheduler.section';

const remembered = () => {
  try {
    return window.localStorage.getItem(STORAGE_KEY) || '';
  } catch {
    return '';
  }
};
const remember = (code) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, code);
  } catch {
    /* storage can be blocked: the choice simply is not remembered */
  }
};

const rememberedSection = () => {
  try {
    const stored = window.localStorage.getItem(SECTION_STORAGE_KEY);
    const s = SECTION_ALIAS[stored] || stored;
    return SECTIONS.some((sec) => sec.key === s) ? s : 'cockpit';
  } catch {
    return 'cockpit';
  }
};
const rememberSection = (sec) => {
  try {
    window.localStorage.setItem(SECTION_STORAGE_KEY, sec);
  } catch {
    /* ignore storage errors */
  }
};

class TabBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('EOD scheduler section crashed', error, info);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="eodsch-pad">
        <div className="eodsch-error" role="alert">
          Something went wrong while showing this section:{' '}
          {String(this.state.error?.message || this.state.error)}
          <div>
            <Button size="sm" variant="outline" onClick={() => this.setState({ error: null })}>
              Try again
            </Button>
          </div>
        </div>
      </div>
    );
  }
}

/**
 * The Control-M style scheduler. Everything in it belongs to ONE environment (Dev, SIT, UAT ...): its own workflow, approval, settings, target
 * servers, runs and schedule. Switching environment never mixes data.
 */
export function SchedulerTab({ initialSection } = {}) {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const envs = useResource(() => svc.listEnvironments(), []);
  usePolling(() => envs.reload(true), 15000); // who serves which environment changes without any click
  const [env, setEnv] = useState(remembered);
  const sectionOf = (key) => SECTION_ALIAS[key] || key;
  const [section, setSectionState] = useState(() =>
    initialSection && SECTIONS.some((sec) => sec.key === sectionOf(initialSection))
      ? sectionOf(initialSection)
      : rememberedSection(),
  );
  const [envFocus, setEnvFocus] = useState(initialSection === 'settings' ? 'settings' : null);
  const setSection = (sec) => {
    const key = sectionOf(sec);
    setSectionState(key);
    rememberSection(key);
    setEnvFocus(sec === 'settings' ? 'settings' : null);
  };
  useEffect(() => {
    if (initialSection && SECTIONS.some((sec) => sec.key === sectionOf(initialSection))) {
      setSectionState(sectionOf(initialSection));
      rememberSection(sectionOf(initialSection));
      setEnvFocus(initialSection === 'settings' ? 'settings' : null);
    }
  }, [initialSection]);
  const [focusRun, setFocusRun] = useState('');
  const [openImportReportOnCockpit, setOpenImportReportOnCockpit] = useState(false);
  const [creating, setCreating] = useState(null);
  const [busy, setBusy] = useState(false);
  const canAdmin = hasPermission('EOD_SCHEDULER_SETTINGS');

  const knownRunIdsRef = useRef(new Set());
  const initialRunsLoadedRef = useRef(false);

  // Check if the selected environment has workflow files and at least one target server
  const envWorkflow = useResource(
    () => (env ? svc.getWorkflow(env).catch(() => null) : Promise.resolve(null)),
    [env],
  );
  const envTargets = useResource(
    () => (env ? svc.listTargets(env).catch(() => []) : Promise.resolve([])),
    [env],
  );
  const envHasFiles = Boolean(
    envWorkflow.data?.loaded || (envWorkflow.data?.files || []).length > 0,
  );
  // listTargets answers { targets, mappings, ... } (the failure fallback above is a plain array): read the list from either
  const envTargetList = Array.isArray(envTargets.data) ? envTargets.data : (envTargets.data?.targets ?? []);
  const envHasTarget = envTargetList.length > 0;
  const scheduleReady = envHasFiles && envHasTarget;

  // Monitor environment runs to auto-switch to Control Run Cockpit whenever any run triggers
  const envRuns = useResource(
    () => (env ? svc.getCockpitRuns(env).catch(() => svc.listRuns(env)) : Promise.resolve([])),
    [env],
  );

  const hasLiveRun = (envRuns.data || []).some((r) =>
    ['RUNNING', 'PAUSED', 'QUEUED'].includes(String(r.status || '').toUpperCase()),
  );
  usePolling(() => envRuns.reload(true), hasLiveRun ? 2000 : 15000);

  // Listen for explicit run trigger events across any subcomponent
  useEffect(() => {
    const onRunTriggered = (e) => {
      const { runId } = e.detail || {};
      if (runId) {
        knownRunIdsRef.current.add(String(runId));
        setFocusRun(String(runId));
        setSection('cockpit');
      }
    };
    window.addEventListener('eod-run-triggered', onRunTriggered);
    return () => window.removeEventListener('eod-run-triggered', onRunTriggered);
  }, []);

  // When env changes, reset run tracking
  useEffect(() => {
    knownRunIdsRef.current.clear();
    initialRunsLoadedRef.current = false;
    setFocusRun('');
  }, [env]);

  // Automatically switch to Control Run Cockpit when any new run is triggered
  useEffect(() => {
    const runs = envRuns.data || [];
    if (!runs.length) return;

    if (!initialRunsLoadedRef.current) {
      runs.forEach((r) => {
        const id = r.id || r.run_id;
        if (id) knownRunIdsRef.current.add(String(id));
      });
      initialRunsLoadedRef.current = true;
      // If any run is actively running right now on initial load, auto-show it in Control Run Cockpit
      const currentlyActiveRun = runs.find((r) =>
        ['RUNNING', 'PAUSED', 'QUEUED'].includes(String(r.status || '').toUpperCase()),
      );
      if (currentlyActiveRun) {
        const activeId = String(currentlyActiveRun.id || currentlyActiveRun.run_id);
        setFocusRun(activeId);
        setSection('cockpit');
      }
      return;
    }

    const newlyTriggeredRun = runs.find((r) => {
      const id = String(r.id || r.run_id || '');
      if (!id || knownRunIdsRef.current.has(id)) return false;
      const st = String(r.status || '').toUpperCase();
      const isLive = ['RUNNING', 'PAUSED', 'QUEUED'].includes(st);
      const startTs = new Date(r.started_at || r.started || 0).getTime();
      const isRecent = startTs > 0 && (Date.now() - startTs) < 45000;
      return isLive || isRecent;
    });

    if (newlyTriggeredRun) {
      const newId = String(newlyTriggeredRun.id || newlyTriggeredRun.run_id);
      knownRunIdsRef.current.add(newId);
      setFocusRun(newId);
      setSection('cockpit');
    }
  }, [envRuns.data]);

  const list = useMemo(() => envs.data ?? [], [envs.data]);
  const current = list.find((e) => e.code === env) ?? null;

  useEffect(() => {
    if (!envs.data) return;
    if (!list.some((e) => e.code === env)) {
      const next = list[0]?.code ?? '';
      setEnv(next);
      if (next) remember(next);
    }
  }, [envs.data, list, env]);

  const choose = (code) => {
    setEnv(code);
    remember(code);
    setFocusRun('');
  };

  const create = async () => {
    setBusy(true);
    try {
      // creating.code is already trimmed in the input's onChange. The name is optional: when it is left empty the server uses the code.
      const made = await svc.createEnvironment(creating.code, creating.name.trim() || undefined);
      toast.success(`Environment ${made.code} created.`);
      setCreating(null);
      await envs.reload(true);
      choose(made.code);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const setEnabled = async (enabled) => {
    try {
      await svc.updateEnvironment(env, { enabled });
      toast.success(
        enabled
          ? 'Environment enabled.'
          : 'Environment disabled: its engine stops serving it and uploads are refused.',
      );
      envs.reload(true);
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  // Only block the page when there is nothing to show. A failed background
  // poll must not replace the section the user is working in.
  if (envs.loading && !envs.data)
    return <PageSkeleton sections={SECTIONS} active={section} canWrite={canAdmin} />;
  if (envs.error && !envs.data) {
    return (
      <div className="eodsch-pad">
        <div className="eodsch-error" role="alert">
          {envs.error}
        </div>
      </div>
    );
  }

  const notice = current ? engineNotice(current) : null;

  const codeProblem =
    creating && creating.code && !isEnvironmentCode(creating.code)
      ? 'Letters, digits, - and _ only, starting with a letter or digit.'
      : '';

  return (
    <>
      <div className="eod-tabs" role="tablist">
        <div className="eod-tabs-nav">
          {SECTIONS.map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={section === key}
              className="eod-tab"
              data-active={section === key}
              onClick={() => setSection(key)}
            >
              <Icon className="eod-tab-icon" />
              <span className="eod-tab-label">{label}</span>
            </button>
          ))}
        </div>

        {/* Environment controls (hidden on global Servers & Queue tab) */}
        {section !== 'serversQueue' ? (
          <div className="eodsch-topbar-right">
            <div className="eodsch-field-inline eodsch-env-select-wrap">
              <span>Environment</span>
              <Select
                value={env}
                onChange={(val) => choose(val)}
                disabled={!list.length}
                width="200px"
                className="eodsch-env-select"
                placeholder="Select environment…"
                options={list.map((e) => ({
                  value: e.code,
                  label: environmentLabel(e),
                }))}
              />
            </div>
            {/* {canAdmin && current ? (
              <div className="eodsch-field-inline">
                <span>Enabled</span>
                <Toggle
                  checked={current.enabled}
                  onChange={setEnabled}
                  ariaLabel="Environment enabled"
                />
              </div>
            ) : null} */}
            {canAdmin ? (
              <Button
                size="sm"
                variant="outline"
                leadingIcon={Plus}
                onClick={() => setCreating({ code: '', name: '' })}
              >
                New Environment
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="eod-body">
        <div className="eodsch">
          {envs.error && envs.data ? (
            <div className="eodsch-notice eodsch-notice-warn" role="status">
              Couldn&apos;t refresh environments: {envs.error}
            </div>
          ) : null}

          {notice ? (
            <div className={`eodsch-notice eodsch-notice-${notice.tone}`} role="status">
              {notice.text}
            </div>
          ) : null}

          {!current ? (
            <div className="eodsch-empty">
              <strong>No environment yet.</strong>
              <p className="eodsch-muted">
                {canAdmin
                  ? 'Create one (for example UAT) to upload a workflow and add its target servers.'
                  : 'Ask an administrator to create an environment for the scheduler.'}
              </p>
            </div>
          ) : (
            <TabBoundary key={`${env}-${section}`}>
              <div className="eodsch-section">
                {section === 'workflow' ? (
                  <WorkflowPanel
                    env={env}
                    onRunStarted={(id) => {
                      setFocusRun(id || '');
                      setSection('cockpit');
                    }}
                  />
                ) : null}
                {section === 'runs' ? <RunsPanel env={env} focusRun={focusRun} /> : null}
                {section === 'cockpit' ? (
                  <CockpitTab
                    key={env}
                    env={env}
                    focusRunId={focusRun}
                    openImportReport={openImportReportOnCockpit}
                    onImportReportOpened={() => setOpenImportReportOnCockpit(false)}
                    onNavigateSection={setSection}
                  />
                ) : null}
                {section === 'schedule' ? (
                  !envWorkflow.loading && !envTargets.loading && !scheduleReady ? (
                    <div className="eodsch-empty">
                      <strong>Schedule is not available yet.</strong>
                      <p className="eodsch-muted">
                        {!envHasFiles && !envHasTarget
                          ? 'Upload a workflow XML file in Control Run Cockpit and configure a Target Server for this environment first.'
                          : !envHasFiles
                            ? 'Upload a workflow XML file in Control Run Cockpit before creating schedules.'
                            : 'Add and connect a Target Server for this environment before creating schedules.'}
                      </p>
                    </div>
                  ) : (
                    <SchedulesNewSection selectedEnv={env} />
                  )
                ) : null}
                {section === 'targets' ? (
                  <EnvironmentPanel
                    env={env}
                    focus={envFocus}
                    onReturnToSchedule={() => setSection('schedule')}
                    onReturnToCockpit={() => {
                      setOpenImportReportOnCockpit(true);
                      setSection('cockpit');
                    }}
                  />
                ) : null}
                {/* {section === 'serversQueue' ? (
                  <ServersQueueTab
                    env={env}
                    onNavigateEnv={(envCode) => {
                      choose(envCode);
                      setSection('cockpit');
                    }}
                  />
                ) : null} */}
              </div>
            </TabBoundary>
          )}

          <AdminModal
            title="New environment"
            isOpen={Boolean(creating)}
            onClose={() => !busy && setCreating(null)}
            size="sm"
            footer={
              <>
                <Button variant="outline" onClick={() => setCreating(null)} disabled={busy}>
                  Cancel
                </Button>
                <Button
                  onClick={create}
                  isLoading={busy}
                  disabled={!creating?.code || Boolean(codeProblem)}
                >
                  Create
                </Button>
              </>
            }
          >
            {creating ? (
              <div className="eodsch-form">
                <label className="eodsch-field">
                  Code (also the queue name, cannot be changed)
                  <input
                    type="text"
                    value={creating.code}
                    maxLength={50}
                    onChange={(e) => setCreating({ ...creating, code: e.target.value.trim() })}
                    placeholder="UAT"
                  />
                  {codeProblem ? <small className="eodsch-bad">{codeProblem}</small> : null}
                  <small className="eodsch-muted">
                    Identifies the environment everywhere: in links, the worker queue and log folders.
                  </small>
                </label>
                <label className="eodsch-field">
                  Description (optional)
                  <input
                    type="text"
                    value={creating.name}
                    maxLength={255}
                    onChange={(e) => setCreating({ ...creating, name: e.target.value })}
                    placeholder="User acceptance testing"
                  />
                  <small className="eodsch-muted">
                    Shown next to the code in the environment list. Leave empty if the code says it all.
                  </small>
                </label>
              </div>
            ) : null}
          </AdminModal>
        </div>
      </div>
    </>
  );
}

export default SchedulerTab;
