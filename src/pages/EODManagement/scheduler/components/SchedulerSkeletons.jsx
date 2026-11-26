import { Skeleton } from '@components/feedback/Skeleton/Skeleton';
import { Button } from '@components/ui/Button/Button';
import { Plus } from 'lucide-react';

const card = {
  background: 'var(--surface-primary)',
  border: '1px solid var(--border-secondary)',
  borderRadius: '12px',
  padding: '16px',
};

/** Placeholder for a panel's content (stat cards and a table) while its data loads. */
export function PanelSkeleton({ rows = 6, heads = null }) {
  return (
    <div role="status" aria-label="Loading" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', gap: '16px' }}>
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} style={{ ...card, flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '14px' }}>
            <Skeleton height={36} width={36} style={{ borderRadius: '8px' }} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 }}>
              <Skeleton height={20} width="35%" />
              <Skeleton height={12} width="75%" />
            </div>
          </div>
        ))}
      </div>
      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <Skeleton height={22} width={160} />
          <Skeleton height={30} width={96} style={{ borderRadius: '6px' }} />
        </div>
        {heads ? (
          <table className="eodsch-table">
            <thead>
              <tr>
                {heads.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>{skeletonRows(heads.length, Math.min(rows, 4))}</tbody>
          </table>
        ) : (
          Array.from({ length: rows }).map((_, i) => (
            <div key={i} style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
              <Skeleton height={18} width="22%" />
              <Skeleton height={22} width={80} style={{ borderRadius: '12px' }} />
              <Skeleton height={14} width="30%" />
              <Skeleton height={14} width="16%" />
            </div>
          ))
        )}
      </div>
    </div>
  );
}

const SETTING_FIELDS = [
  'Jobs running at once per workflow',
  'Default job timeout in seconds (0 = none)',
  'Time zone of planned times',
  'A job whose time passed while the engine was down',
  'Grace period for missed jobs in seconds',
];

const toggleSkeleton = <Skeleton height={20} width={36} style={{ borderRadius: '10px' }} />;

/** Settings while they load: the labels and buttons are fixed text, only the stored values are skeletons. */
export function SettingsSkeleton({ env }) {
  return (
    <div className="eodsch-card eodsch-form eodsch-settings" role="status" aria-label="Loading">
      <p className="eodsch-muted">
        Settings of {env ? <strong>{env}</strong> : 'this environment'}. They are bound into the approval: saving a change means the
        workflow must be approved again.
      </p>
      <div className="eodsch-field-inline">
        <span>Run commands over SSH</span>
        {toggleSkeleton}
      </div>
      {SETTING_FIELDS.map((label) => (
        <div key={label} className="eodsch-field">
          {label}
          <Skeleton height={34} width="100%" style={{ borderRadius: '6px' }} />
        </div>
      ))}
      <div className="eodsch-field-inline">
        <span>Assume conditions no job creates are already present</span>
        {toggleSkeleton}
      </div>
      <div className="eodsch-field-inline">
        <span>A forced run ignores the day-of-week rules</span>
        {toggleSkeleton}
      </div>
      <div className="eodsch-field">
        Extra variables available to every job (JSON)
        <Skeleton height={110} width="100%" style={{ borderRadius: '6px' }} />
      </div>
      <div className="eodsch-actions" style={{ justifyContent: 'flex-end' }}>
        <Button variant="outline" disabled>
          Discard
        </Button>
        <Button disabled>Save changes</Button>
      </div>
    </div>
  );
}

const QUEUE_HEADS = ['State', 'Environment', 'Job Name', 'Workflow', 'Server IP / Target', 'Run ID', 'Queue / Execution Reason'];

const TARGET_HEADS = ['Name', 'Address', 'Auth', 'Host key', 'Secret', 'NODEIDs', 'Max jobs at once', 'Ready'];

const skeletonRows = (cols, rows) =>
  Array.from({ length: rows }).map((_, r) => (
    <tr key={r}>
      {Array.from({ length: cols }).map((__, c) => (
        <td key={c}>
          <Skeleton height={14} width={c === 0 ? '80%' : '60%'} />
        </td>
      ))}
    </tr>
  ));

/** Target servers while they load: titles, the Add server button and column headers are fixed; the rows are skeletons. */
export function TargetsSkeleton({ env, canWrite = false }) {
  return (
    <div className="eodsch-stack" role="status" aria-label="Loading">
      <div className="eodsch-card eodsch-table-wrap">
        <div className="eodsch-toolbar">
          <div>
            <strong>Target servers</strong>
            <div className="eodsch-muted">
              Machines in {env ? <strong>{env}</strong> : 'this environment'} that jobs run on over SSH. Hosts are only trusted by
              their pinned key; secrets are never shown again.
            </div>
          </div>
          {canWrite ? (
            <Button size="sm" leadingIcon={Plus} disabled>
              Add server
            </Button>
          ) : null}
        </div>
        <table className="eodsch-table">
          <thead>
            <tr>
              {TARGET_HEADS.map((h) => (
                <th key={h}>{h}</th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>{skeletonRows(TARGET_HEADS.length + 1, 3)}</tbody>
        </table>
      </div>
      <div className="eodsch-card eodsch-table-wrap">
        <div className="eodsch-toolbar">
          <div>
            <strong>NODEID mapping</strong>
            <div className="eodsch-muted">
              Each job runs on the server its NODEID is mapped to (exact match, no default). A job with an unmapped NODEID cannot be
              approved.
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
          <tbody>{skeletonRows(3, 3)}</tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Placeholder for the whole EOD Management 2 page while its data loads. The tab labels are static text, so they are shown as
 * they are; only the environment controls and the panel content, which come from the server, are skeletons.
 */
export function PageSkeleton({ sections = [], active = '', canWrite = false }) {
  return (
    <>
      <div className="eod-tabs" role="tablist">
        <div className="eod-tabs-nav">
          {sections.map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active === key}
              className="eod-tab"
              data-active={active === key}
              disabled
            >
              <Icon className="eod-tab-icon" />
              <span className="eod-tab-label">{label}</span>
            </button>
          ))}
        </div>
        <div className="eodsch-topbar-right" aria-hidden="true">
          <Skeleton height={30} width={220} style={{ borderRadius: '6px' }} />
        </div>
      </div>
      <div className="eod-body">
        <div className="eodsch">
          {active === 'settings' ? (
            <SettingsSkeleton />
          ) : active === 'targets' ? (
            <TargetsSkeleton canWrite={canWrite} />
          ) : active === 'serversQueue' ? (
            <PanelSkeleton heads={QUEUE_HEADS} />
          ) : (
            <PanelSkeleton />
          )}
        </div>
      </div>
    </>
  );
}
