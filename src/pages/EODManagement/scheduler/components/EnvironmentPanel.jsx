import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { eodSchedulerService as svc } from '@services/eodSchedulerService';
import { useResource } from '../useResource';
import { SettingsPanel } from './SettingsPanel';
import { TargetsPanel } from './TargetsPanel';

/** One tile of the readiness strip: what is needed, whether it is in place, and (when it is not) a button to the place that fixes it. */
function Check({ ok, label, detail, target, onGo }) {
  const body = (
    <>
      <span className="eodenv-check-icon" aria-hidden="true">
        {ok ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
      </span>
      <span className="eodenv-check-text">
        <span className="eodenv-check-label">{label}</span>
        <span className="eodenv-check-detail">{detail || (ok ? 'Ready' : 'Needs attention')}</span>
      </span>
    </>
  );
  return ok || !target ? (
    <li className={`eodenv-check ${ok ? 'is-ok' : 'is-todo'}`}>{body}</li>
  ) : (
    <li className="eodenv-check is-todo">
      <button type="button" className="eodenv-check-btn" onClick={() => onGo(target)}>
        {body}
      </button>
    </li>
  );
}

/**
 * The environment execution setup in one place: a readiness summary on top, then the target servers (with the NODEID mapping)
 * and the execution settings. The two panels are the same ones that used to be separate tabs; nothing in them changed.
 * focus = 'settings' scrolls to the settings (links to the old Settings tab land there).
 */
export function EnvironmentPanel({ env, onReturnToSchedule, focus = null }) {
  const settings = useResource(() => svc.getSettings(env), [env]);
  const targets = useResource(() => svc.listTargets(env), [env]);
  const ready = useResource(() => svc.getReadiness(env), [env]);
  const [view, setView] = useState(focus === 'settings' ? 'settings' : 'servers');
  const timer = useRef(0);
  const go = (where) => setView(where === 'settings' ? 'settings' : 'servers');

  useEffect(() => {
    if (focus) setView(focus === 'settings' ? 'settings' : 'servers');
  }, [focus]);
  useEffect(() => () => clearTimeout(timer.current), []);

  // the panels below save by themselves: after a click inside them the summary reads the new state
  const refreshSoon = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      settings.reload(true);
      targets.reload(true);
      ready.reload(true);
    }, 1200);
  };

  const list = targets.data?.targets ?? [];
  const enabled = list.filter((t) => t.enabled);
  const nodeids = targets.data?.workflow_nodeids ?? [];
  const unmapped = nodeids.filter((n) => !n.mapped).length;
  const serverReady = (t) => {
    const r = ready.data?.targets?.find((x) => x.id === t.id);
    return r ? Object.values(r.checks).every(Boolean) : false;
  };
  const notReady = enabled.filter((t) => !serverReady(t)).length;
  const loaded = Boolean(settings.data && targets.data && ready.data);

  const checks = [
    {
      key: 'ssh',
      ok: Boolean(settings.data?.ssh_execution_enabled),
      label: 'SSH execution',
      detail: settings.data?.ssh_execution_enabled ? 'On' : 'Off: jobs cannot be dispatched',
      target: 'settings',
    },
    {
      key: 'server',
      ok: enabled.length > 0,
      label: 'Target server',
      detail: enabled.length ? `${enabled.length} enabled` : 'Add a server and enable it',
      target: 'servers',
    },
    {
      key: 'ready',
      ok: enabled.length > 0 && notReady === 0,
      label: 'Server readiness',
      detail: notReady
        ? `${notReady} server${notReady === 1 ? '' : 's'} not ready`
        : enabled.length
          ? 'Authentication and host key set'
          : 'No server yet',
      target: 'servers',
    },
    {
      key: 'nodeids',
      ok: unmapped === 0,
      label: 'NODEID mapping',
      detail: unmapped
        ? `${unmapped} of ${nodeids.length} not mapped`
        : nodeids.length
          ? `All ${nodeids.length} mapped`
          : 'No workflow loaded yet',
      target: 'servers',
    },
  ];
  const todo = checks.filter((c) => !c.ok).length;
  const allReady = loaded && todo === 0;

  const sshOff = settings.data ? !settings.data.ssh_execution_enabled : false;
  const serverAlerts = (enabled.length === 0 ? 1 : 0) + (notReady ? 1 : 0) + (unmapped ? 1 : 0);

  return (
    <div className="eodsch-stack eodenv" onClickCapture={refreshSoon}>
      {loaded ? (
        <div className={`eodenv-summary ${allReady ? 'is-ready' : ''}`} role="region" aria-label="Readiness">
          <div className="eodenv-summary-head">
            <strong>{allReady ? 'Ready to run' : 'Set up this environment'}</strong>
            <span className="eodenv-note">
              {allReady
                ? 'Approve the workflow in the Control Run Cockpit.'
                : 'Fix the items below, then approve the workflow in the Control Run Cockpit. A change to a setting or a server means the approval must be given again.'}
            </span>
          </div>
          <ul className="eodenv-checks">
            {checks.map((c) => (
              <Check key={c.key} {...c} onGo={go} />
            ))}
          </ul>
        </div>
      ) : null}

      <div className="eodenv-switch" role="tablist" aria-label="Environment sections">
        <button
          type="button"
          role="tab"
          aria-selected={view === 'servers'}
          className={`eodenv-switch-btn ${view === 'servers' ? 'is-active' : ''}`}
          onClick={() => setView('servers')}
        >
          Servers &amp; NODEID mapping
          {loaded && serverAlerts ? <span className="eodenv-dot is-todo">{serverAlerts}</span> : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'settings'}
          className={`eodenv-switch-btn ${view === 'settings' ? 'is-active' : ''}`}
          onClick={() => setView('settings')}
        >
          Execution settings
          {loaded && sshOff ? <span className="eodenv-dot is-todo">1</span> : null}
        </button>
      </div>

      {/* both stay mounted, so an unsaved edit in one is not lost when the other is shown */}
      <section hidden={view !== 'servers'} aria-label="Target servers" className="eodenv-section">
        <TargetsPanel env={env} onReturnToSchedule={onReturnToSchedule} />
      </section>
      <section hidden={view !== 'settings'} aria-label="Execution settings" className="eodenv-section">
        <SettingsPanel env={env} />
      </section>
    </div>
  );
}

export default EnvironmentPanel;
