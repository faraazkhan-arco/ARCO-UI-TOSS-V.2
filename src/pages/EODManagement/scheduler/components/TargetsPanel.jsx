import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Button } from '@components/ui/Button/Button';
import Select from '@components/forms/Select/Select';
import { AdminModal } from '@components/ui/AdminModal/AdminModal';
import { Toggle } from '@components/ui/Toggle/Toggle';
import { useAuth } from '@hooks/useAuth';
import { useToast } from '@hooks/useToast';
import { eodSchedulerService as svc, errorText } from '@services/eodSchedulerService';
import { hasPendingScheduleReturn, isFingerprint } from '../schedulerModel';
import { useResource } from '../useResource';
import { TargetsSkeleton } from './SchedulerSkeletons';

const EMPTY = {
  name: '',
  host: '',
  port: 22,
  username: '',
  method: 'password',
  pin: true,
  fingerprint: '',
  enabled: true,
  secret: '',
  limit: '',
};

const CHECK_LABELS = {
  enabled: 'Enabled',
  authentication: 'Authentication chosen',
  host_key_pinned: 'Host key pinned',
  nodeid_mapped: 'NODEID mapped',
  secret_saved: 'Secret saved',
};

function formOf(t) {
  return {
    name: t.name,
    host: t.host,
    port: t.port,
    username: t.username,
    method: t.auth.method,
    pin: t.host_key.policy === 'strict-fingerprint',
    fingerprint: t.host_key.fingerprint || '',
    enabled: t.enabled,
    secret: '',
    limit: t.machine?.max_concurrent ?? '',
  };
}

/** "4 jobs, 3 in use", or "no limit"; who else uses the machine goes in the tooltip. */
function machineText(m) {
  if (!m || m.max_concurrent == null)
    return m?.in_use ? `no limit (${m.in_use} in use)` : 'no limit';
  return `${m.in_use}/${m.max_concurrent} in use`;
}

function sharedText(m) {
  return (m?.shared_with ?? []).map((s) => `${s.environment} (${s.name})`).join(', ');
}

function bodyOf(f) {
  return {
    name: f.name.trim(),
    host: f.host.trim(),
    port: Number(f.port),
    username: f.username.trim(),
    enabled: f.enabled,
    auth: { method: f.method },
    // the password (or private key) travels as "secret" in this same request: the server encrypts it and never returns it;
    // empty on an edit means "keep the saved one"
    ...(f.method !== 'unconfigured' && f.secret ? { secret: f.secret } : {}),
    host_key: f.pin
      ? { policy: 'strict-fingerprint', fingerprint: f.fingerprint.trim() }
      : { policy: 'unconfigured', fingerprint: '' },
    max_concurrent: String(f.limit).trim() === '' ? null : Number(f.limit),
  };
}

const OTHER_NODEID = '__other__'; // dropdown choice that reveals a text box for a NODEID the workflow does not use (yet)

/** SSH target servers of one environment, their write-only secrets, and the NODEID mappings that decide which server runs which job. */
export function TargetsPanel({ env, onReturnToSchedule, onReturnToCockpit, onSettingsChanged }) {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canWrite = hasPermission('EOD_SCHEDULER_TARGETS');
  const data = useResource(() => svc.listTargets(env), [env]);
  const ready = useResource(() => svc.getReadiness(env), [env]);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(null); // {id?, ...fields}
  const [removal, setRemoval] = useState(null);
  const [mapRemoval, setMapRemoval] = useState(null); // the NODEID mapping waiting for the user's confirmation
  const [map, setMap] = useState({ nodeid: '', custom: '', target: '' });

  const refresh = () => {
    data.reload(true);
    ready.reload(true);
  };

  const run = async (fn, ok, after) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
      refresh();
      after?.();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (data.loading && !data.data) return <TargetsSkeleton env={env} canWrite={canWrite} />;
  if (data.error)
    return (
      <div className="eodsch-error" role="alert">
        {data.error}
      </div>
    );
  const { targets, mappings, auth_methods: methods, secrets_available: secretsOk } = data.data;
  const nameOf = (id) => targets.find((t) => t.id === id)?.name ?? id;
  const workflowNodeids = data.data.workflow_nodeids ?? [];
  const unmappedNodeids = workflowNodeids.filter((n) => !n.mapped).map((n) => n.nodeid);
  const chosenNodeid = (map.nodeid === OTHER_NODEID ? map.custom : map.nodeid).trim();

  const formProblem =
    form &&
    (!form.name.trim()
      ? 'Give the server a name.'
      : !form.host.trim()
        ? 'Enter the host name or IP address.'
        : !form.username.trim()
          ? 'Enter the SSH user name.'
          : !(Number(form.port) >= 1 && Number(form.port) <= 65535)
            ? 'The port must be 1 to 65535.'
            : form.pin && !isFingerprint(form.fingerprint)
              ? 'The fingerprint must look like SHA256:… (as printed by ssh-keygen -lf).'
              : String(form.limit).trim() !== '' &&
                  !(Number.isInteger(Number(form.limit)) && Number(form.limit) >= 1)
                ? 'Max jobs at once must be empty (no limit) or a whole number of at least 1.'
                : !form.id && form.method !== 'unconfigured' && !form.secret.trim()
                  ? form.method === 'private_key'
                    ? 'Paste the private key of this server.'
                    : 'Enter the password of this server.'
                  : '');

  const ensureSshEnabled = async () => {
    try {
      const st = await svc.getSettings(env);
      if (!st.ssh_execution_enabled) {
        await svc.updateSettings(env, { ssh_execution_enabled: true });
      }
      onSettingsChanged?.();
    } catch {
      // the user may not be allowed to change settings: the Execution settings tab still has the switch
    }
  };

  const save = () =>
    run(
      async () => {
        if (form.id) await svc.updateTarget(env, form.id, bodyOf(form));
        else await svc.createTarget(env, bodyOf(form));
        // the first server of the environment switches "Run commands over SSH" on (it is on by default once a server is connected)
        if (!form.id && targets.length === 0) {
          await ensureSshEnabled();
        }
      },
      form.id
        ? 'Target server updated. If it was approved, review and approve again.'
        : 'Target server added.',
      () => setForm(null),
    );

  return (
    <div className="eodsch-stack">
      {hasPendingScheduleReturn() && (
        <div className="eodsch-mapping-banner">
          <div className="eodsch-mapping-banner-left">
            <Check size={18} color="#16a34a" />
            <div>
              <div className="eodsch-mapping-banner-title">Workflow XML Uploaded for {env}</div>
              <div className="eodsch-mapping-banner-desc">
                Map your NODEID(s) to target servers below. When mapped, you will be taken back to
                complete the schedule.
              </div>
            </div>
          </div>
          {onReturnToSchedule && (
            <Button size="sm" trailingIcon={ArrowRight} onClick={onReturnToSchedule}>
              Back to Schedule &amp; Fill Details
            </Button>
          )}
        </div>
      )}

      {!secretsOk ? (
        <div className="eodsch-error" role="alert">
          No secret key is configured on the server (EOD_SCHEDULER_SECRET_KEY), so passwords and
          keys cannot be saved or used. Ask an administrator to set it.
        </div>
      ) : null}

      <div className="eodsch-card eodsch-table-wrap">
        <div className="eodsch-toolbar">
          <div>
            <strong>Target servers</strong>
            <div className="eodsch-muted">
              Machines in <strong>{env}</strong> that jobs run on over SSH. Hosts are only trusted
              by their pinned key; secrets are never shown again.
            </div>
          </div>
          {canWrite ? (
            <Button size="sm" leadingIcon={Plus} onClick={() => setForm({ ...EMPTY })}>
              Add server
            </Button>
          ) : null}
        </div>
        <table className="eodsch-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Address</th>
              <th>Auth</th>
              <th>Host key</th>
              <th>SSH</th>
              <th>NODEIDs</th>
              <th>Max jobs at once</th>
              <th>Ready</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {targets.map((t) => {
              const r = ready.data?.targets?.find((x) => x.id === t.id);
              return (
                <tr key={t.id}>
                  <td>
                    {t.name}
                    {t.enabled ? '' : ' (disabled)'}
                  </td>
                  <td>
                    {t.username}@{t.host}:{t.port}
                  </td>
                  <td>{t.auth.method}</td>
                  <td title={t.host_key.fingerprint}>
                    {t.host_key.policy === 'strict-fingerprint' ? 'pinned' : 'not pinned'}
                  </td>
                  <td>{t.ssh_configured ? 'configured' : 'missing'}</td>
                  <td>{t.nodeids.join(', ') || '—'}</td>
                  <td
                    title={
                      sharedText(t.machine)
                        ? `Limit for the whole machine, shared with ${sharedText(t.machine)}`
                        : 'Limit for the whole machine, across all environments'
                    }
                  >
                    {machineText(t.machine)}
                    {t.machine?.shared_with?.length ? (
                      <div className="eodsch-muted">
                        shared with{' '}
                        {[...new Set(t.machine.shared_with.map((s) => s.environment))].join(', ')}
                      </div>
                    ) : null}
                  </td>
                  <td
                    title={
                      r
                        ? Object.entries(r.checks)
                            .filter(([, ok]) => !ok)
                            .map(([k]) => CHECK_LABELS[k])
                            .join(', ')
                        : ''
                    }
                  >
                    {r ? (
                      r.ready ? (
                        <Check size={14} aria-label="Ready" />
                      ) : (
                        <X size={14} aria-label="Not ready" />
                      )
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="eodsch-row-actions">
                    {canWrite ? (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          leadingIcon={Pencil}
                          aria-label={`Edit ${t.name}`}
                          onClick={() => setForm({ id: t.id, ...formOf(t) })}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          leadingIcon={Trash2}
                          aria-label={`Delete ${t.name}`}
                          onClick={() => setRemoval(t)}
                        />
                      </>
                    ) : null}
                  </td>
                </tr>
              );
            })}
            {!targets.length ? (
              <tr>
                <td colSpan={9} className="eodsch-muted">
                  No target server yet. Add one with its password, pin its host key and map its
                  NODEIDs.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="eodsch-card eodsch-table-wrap">
        <div className="eodsch-toolbar">
          <div>
            <strong>NODEID mapping</strong>
            <div className="eodsch-muted">
              Each job runs on the server its NODEID is mapped to (exact match, no default). A job
              with an unmapped NODEID cannot be approved.
            </div>
          </div>
        </div>
        <table className="eodsch-table">
          <thead>
            <tr>
              <th>NODEID</th>
              <th>Target server</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {mappings.map((m) => (
              <tr key={m.nodeid}>
                <td>{m.nodeid}</td>
                <td>{nameOf(m.target_id)}</td>
                <td className="eodsch-row-actions">
                  {canWrite ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      leadingIcon={Trash2}
                      aria-label={`Remove the mapping of ${m.nodeid}`}
                      onClick={() => setMapRemoval(m)}
                    />
                  ) : null}
                </td>
              </tr>
            ))}
            {!mappings.length ? (
              <tr>
                <td colSpan={3} className="eodsch-muted">
                  No NODEID is mapped.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        {canWrite && targets.length ? (
          <div className="eodsch-inline-form">
            <div className="eodsch-field" role="group">
              NODEID
              <Select
                value={map.nodeid}
                onChange={(val) => setMap({ ...map, nodeid: val })}
                width="100%"
                className="cr-run-switch-select"
                placeholder={
                  unmappedNodeids.length
                    ? `Choose… (${unmappedNodeids.length} not mapped yet)`
                    : workflowNodeids.length
                      ? 'Every NODEID of the workflow is mapped'
                      : 'Choose…'
                }
                options={[
                  ...unmappedNodeids.map((n) => ({ value: n, label: n })),
                  { value: OTHER_NODEID, label: 'Other (type it)…' },
                ]}
              />
            </div>
            {map.nodeid === OTHER_NODEID ? (
              <label className="eodsch-field">
                NODEID as written in the XML
                <input
                  type="text"
                  value={map.custom}
                  onChange={(e) => setMap({ ...map, custom: e.target.value })}
                />
              </label>
            ) : null}
            <div className="eodsch-field" role="group">
              Target server
              <Select
                value={map.target}
                onChange={(val) => setMap({ ...map, target: val })}
                width="100%"
                className="cr-run-switch-select"
                placeholder="Choose a target server…"
                options={targets.map((t) => ({ value: String(t.id), label: t.name }))}
              />
            </div>
            <Button
              size="sm"
              disabled={!chosenNodeid || !map.target}
              isLoading={busy}
              onClick={() =>
                run(
                  async () => {
                    await svc.setMapping(env, chosenNodeid, map.target);
                    await ensureSshEnabled();
                  },
                  'Mapping saved. If a workflow was approved, review and approve again.',
                  () => {
                    setMap({ nodeid: '', custom: '', target: '' });
                    if (hasPendingScheduleReturn() && onReturnToSchedule) {
                      toast.success('Mapping saved! Returning to schedule to fill details…');
                      setTimeout(() => {
                        onReturnToSchedule();
                      }, 500);
                    }
                  },
                )
              }
            >
              Map
            </Button>
          </div>
        ) : null}
      </div>

      <AdminModal
        title={form?.id ? 'Edit target server' : 'Add target server'}
        isOpen={Boolean(form)}
        onClose={() => !busy && setForm(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setForm(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={save} isLoading={busy} disabled={Boolean(formProblem)}>
              Save
            </Button>
          </>
        }
      >
        {form ? (
          <div className="eodsch-form">
            <label className="eodsch-field">
              Name
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </label>
            <label className="eodsch-field">
              Host name or IP address
              <input
                type="text"
                value={form.host}
                onChange={(e) => setForm({ ...form, host: e.target.value })}
              />
            </label>
            <label className="eodsch-field">
              SSH port
              <input
                type="number"
                min="1"
                max="65535"
                value={form.port}
                onChange={(e) => setForm({ ...form, port: e.target.value })}
              />
            </label>
            <label className="eodsch-field">
              SSH user
              <input
                type="text"
                value={form.username}
                autoComplete="off"
                onChange={(e) => setForm({ ...form, username: e.target.value })}
              />
            </label>
            <div className="eodsch-field" role="group">
              Authentication
              <Select
                value={form.method}
                onChange={(val) => setForm({ ...form, method: val })}
                width="100%"
                className="cr-run-switch-select"
                placeholder="Choose…"
                options={methods.map((m) => ({ value: m, label: m }))}
              />
              {form.id && targets.find((t) => t.id === form.id)?.auth.method !== form.method ? (
                <small className="eodsch-bad">Changing the method removes the saved secret.</small>
              ) : null}
            </div>
            <label className="eodsch-check">
              <input
                type="checkbox"
                checked={form.pin}
                disabled={Boolean(form.id)}
                onChange={(e) => setForm({ ...form, pin: e.target.checked })}
              />
              Trust only this host key (required to run anything)
            </label>
            {form.pin ? (
              <label className="eodsch-field">
                Host key fingerprint
                <input
                  type={form.id ? 'password' : 'text'}
                  value={form.id ? (form.fingerprint ? '••••••••••••••••' : '') : form.fingerprint}
                  placeholder="SHA256:…"
                  disabled={Boolean(form.id)}
                  readOnly={Boolean(form.id)}
                  onChange={(e) => {
                    if (!form.id) setForm({ ...form, fingerprint: e.target.value });
                  }}
                />
                <small className="eodsch-muted">
                  {form.id
                    ? 'Host key fingerprint is locked and hidden for existing servers.'
                    : 'Read it on the server: ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub -E sha256. Do not copy it from a first connection.'}
                </small>
              </label>
            ) : null}
            {form.method === 'private_key' ? (
              <label className="eodsch-field">
                Private key{form.id ? '' : ' (required)'} (unencrypted RSA, ECDSA or Ed25519)
                <textarea
                  rows={6}
                  spellCheck={false}
                  autoComplete="off"
                  className="eodsch-mono"
                  value={form.secret}
                  onChange={(e) => setForm({ ...form, secret: e.target.value })}
                />
                <small className="eodsch-muted">
                  Encrypted before it is stored and never shown again.{' '}
                  {form.id ? 'Leave empty to keep the saved key.' : ''}
                </small>
              </label>
            ) : null}
            {form.method === 'password' ? (
              <label className="eodsch-field">
                Password{form.id ? '' : ' (required)'}
                <input
                  type="password"
                  autoComplete="new-password"
                  value={form.secret}
                  onChange={(e) => setForm({ ...form, secret: e.target.value })}
                />
                <small className="eodsch-muted">
                  Encrypted before it is stored and never shown again.{' '}
                  {form.id ? 'Leave empty to keep the saved password.' : ''}
                </small>
              </label>
            ) : null}
            <label className="eodsch-field">
              Max jobs at once on this machine
              <input
                type="number"
                min="1"
                step="1"
                placeholder="no limit"
                value={form.limit}
                onChange={(e) => setForm({ ...form, limit: e.target.value })}
              />
              <small className="eodsch-muted">
                Counts jobs from every environment and workflow that runs on this machine. Leave
                empty for no limit. Jobs over the limit wait for a free slot.
              </small>
              {(() => {
                const shared = sharedText(targets.find((t) => t.id === form.id)?.machine);
                return shared ? (
                  <small className="eodsch-bad">
                    This machine is also used by {shared}; changing the limit applies to them too.
                  </small>
                ) : null;
              })()}
            </label>
            <div className="eodsch-field-inline">
              <span>Enabled</span>
              <Toggle
                checked={form.enabled}
                onChange={(v) => setForm({ ...form, enabled: v })}
                ariaLabel="Enabled"
              />
            </div>
            {formProblem ? <small className="eodsch-bad">{formProblem}</small> : null}
          </div>
        ) : null}
      </AdminModal>

      <AdminModal
        title="Delete this NODEID mapping?"
        isOpen={Boolean(mapRemoval)}
        onClose={() => !busy && setMapRemoval(null)}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setMapRemoval(null)} disabled={busy}>
              Keep
            </Button>
            <Button
              variant="danger"
              onClick={() =>
                run(
                  () => svc.deleteMapping(env, mapRemoval.nodeid),
                  'Mapping removed.',
                  () => setMapRemoval(null),
                )
              }
              isLoading={busy}
            >
              Delete
            </Button>
          </>
        }
      >
        <p>
          The mapping of NODEID {mapRemoval?.nodeid} to{' '}
          {mapRemoval ? nameOf(mapRemoval.target_id) : ''} is removed. Jobs with this NODEID cannot
          be approved or run until it is mapped again.
        </p>
      </AdminModal>

      <AdminModal
        title="Delete this target server?"
        isOpen={Boolean(removal)}
        onClose={() => !busy && setRemoval(null)}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setRemoval(null)} disabled={busy}>
              Keep
            </Button>
            <Button
              variant="danger"
              onClick={() =>
                run(
                  () => svc.deleteTarget(env, removal.id),
                  'Target server deleted.',
                  () => setRemoval(null),
                )
              }
              isLoading={busy}
            >
              Delete
            </Button>
          </>
        }
      >
        <p>
          {removal?.name} and its saved secret are removed. A server that is still mapped to NODEIDs
          cannot be deleted; remove those mappings first.
        </p>
      </AdminModal>
    </div>
  );
}

export default TargetsPanel;
