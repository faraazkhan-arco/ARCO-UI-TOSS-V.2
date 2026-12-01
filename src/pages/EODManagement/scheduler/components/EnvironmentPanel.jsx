import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { Button } from '@components/ui/Button/Button';
import { Toggle } from '@components/ui/Toggle/Toggle';
import { useAuth } from '@hooks/useAuth';
import { useToast } from '@hooks/useToast';
import { eodSchedulerService as svc, errorText } from '@services/eodSchedulerService';
import { useResource } from '../useResource';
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
 * The environment execution setup in one place: a readiness summary on top, then the target servers and the NODEID mapping,
 * and under them "Run commands over SSH", which is switched on by itself when the first target server is added.
 */
export function EnvironmentPanel({ env, onReturnToSchedule, onReturnToCockpit }) {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const settings = useResource(() => svc.getSettings(env), [env]);
  const targets = useResource(() => svc.listTargets(env), [env]);
  const ready = useResource(() => svc.getReadiness(env), [env]);
  const workflow = useResource(() => svc.getCockpitDefinition(env), [env]);
  const timer = useRef([]);

  useEffect(() => () => timer.current.forEach(clearTimeout), []);
  const go = () => {}; // the tiles point at the servers below, which are always on this page

  // the panels below save by themselves: after a click inside them the summary and the SSH switch read the new state
  // (twice: adding a server is several calls, the first read can come before the last one is done)
  const refreshSoon = () => {
    timer.current.forEach(clearTimeout);
    timer.current = [1200, 3500].map((ms) =>
      setTimeout(() => {
        settings.reload(true);
        targets.reload(true);
        ready.reload(true);
        workflow.reload(true);
      }, ms),
    );
  };

  const setSsh = async (on) => {
    try {
      await svc.updateSettings(env, { ssh_execution_enabled: on });
      await Promise.all([settings.reload(true), ready.reload(true)]);
    } catch (err) {
      toast.error(errorText(err));
    }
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
      target: null,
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
  const isWorkflowApproved = Boolean(workflow.data?.loaded && workflow.data?.approved);


  return (
    <div className="eodsch-stack eodenv" onClickCapture={refreshSoon}>
      {loaded ? (
        <div className={`eodenv-summary ${allReady ? 'is-ready' : ''}`} role="region" aria-label="Readiness">
          <div className="eodenv-summary-head" style={{ alignItems: 'center' }}>
            <strong>{allReady ? 'Ready to run' : 'Set up this environment'}</strong>
            <span className="eodenv-note">
              {allReady
                ? isWorkflowApproved
                  ? 'Workflow is approved and ready to run in the Control Run Cockpit.'
                  : 'Approve the workflow in the Control Run Cockpit.'
                : 'Fix the items below, then approve the workflow in the Control Run Cockpit. A change to a setting or a server means the approval must be given again.'}
            </span>
            {onReturnToCockpit ? (
              <Button
                variant="outline"
                size="sm"
                leadingIcon={ArrowLeft}
                onClick={onReturnToCockpit}
                style={{ marginLeft: 'auto' }}
              >
                Back to Cockpit
              </Button>
            ) : null}
          </div>
          <ul className="eodenv-checks">
            {checks.map((c) => (
              <Check key={c.key} {...c} onGo={go} />
            ))}
          </ul>
        </div>
      ) : null}

      <section aria-label="Target servers" className="eodenv-section">
        <TargetsPanel
          env={env}
          onReturnToSchedule={onReturnToSchedule}
          onReturnToCockpit={onReturnToCockpit}
          onSettingsChanged={() => Promise.all([settings.reload(true), ready.reload(true)])}
        />
      </section>

      <div className="eodsch-card eodenv-ssh-card">
        <div className="eodsch-field-inline eodenv-ssh">
          <span>Run commands over SSH</span>
          <Toggle
            checked={Boolean(settings.data?.ssh_execution_enabled)}
            disabled={!settings.data || list.length === 0 || !hasPermission('EOD_SCHEDULER_SETTINGS')}
            onChange={setSsh}
            ariaLabel="Run commands over SSH"
          />
        </div>
        <small className="eodsch-muted">
          {list.length === 0
            ? 'Switches on by itself as soon as a target server is added.'
            : 'On by default once a target server is added. Jobs are dispatched to the servers over SSH.'}
        </small>
      </div>
    </div>
  );
}

export default EnvironmentPanel;
