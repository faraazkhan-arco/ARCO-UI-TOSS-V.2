import { Check, Circle, Gauge, GitFork, Layers, ListOrdered, Play, Plus, Search, SkipForward, TrendingUp, X } from 'lucide-react';
import { Skeleton } from '@components/feedback/Skeleton/Skeleton';

const KPIS = [
  ['total', 'Total Jobs', <Layers key="i" size={18} />],
  ['completed', 'Completed', <Check key="i" size={18} />],
  ['failed', 'Failed', <X key="i" size={18} />],
  ['running', 'Running', <Play key="i" size={18} fill="currentColor" />],
  ['skipped', 'Skipped', <SkipForward key="i" size={18} />],
  ['waiting', 'Waiting', <Circle key="i" size={18} />],
];
const FILTERS = ['All', 'Done', 'Failed', 'Running', 'Skipped', 'Waiting'];
const CARDS = [
  ['Job Status Trend', <TrendingUp key="i" size={16} className="cr-card-icon-title" />],
  ['Run Status', <Gauge key="i" size={16} className="cr-card-icon-title" />],
  ['Application Status', <GitFork key="i" size={16} className="cr-card-icon-title" />],
];
const TABLE_COLUMNS = ['Job', 'Schedule', 'Waits', 'Target', 'Command', 'Status', 'Actions'];

/**
 * The Overview tab while the run loads: every fixed part (labels, card titles, filter buttons, search box, Add Job, table headers)
 * is shown as it is, and only the values (counts, charts, rows) are grey placeholders. It reuses the real layout classes, so
 * nothing jumps when the data arrives and the fixed-height fit still applies.
 */
export function OverviewSkeleton({ label = 'Loading overview', canEdit = false, onAddJob }) {
  return (
    <div className="cr-overview-content cr-overview-wrapper" aria-busy="true" aria-label={label}>
      <div className="cr-overview-kpi-row">
        {KPIS.map(([kind, text, icon]) => (
          <div className="cr-kpi-tile" key={kind}>
            <div className={`cr-kpi-icon-box ${kind}`}>{icon}</div>
            <div className="cr-kpi-text">
              <span className="cr-kpi-label">{text}</span>
              <Skeleton width={36} height={22} style={{ marginTop: 4 }} />
            </div>
          </div>
        ))}
      </div>

      <div className="cr-overview-middle-grid">
        {CARDS.map(([title, icon]) => (
          <section className="cr-card" key={title}>
            <header className="cr-card-header">
              <div className="cr-card-header-left">
                {icon}
                <h3 className="cr-card-title">{title}</h3>
              </div>
            </header>
            <Skeleton variant="rect" width="100%" height={96} />
          </section>
        ))}
      </div>

      <section className="cr-jobs-section">
        <header className="cr-jobs-panel-header">
          <div className="cr-jobs-panel-title-group">
            <ListOrdered size={18} className="cr-panel-icon" />
            <h3 className="cr-jobs-panel-title">Jobs</h3>
            <div className="cr-jobs-status-filters" role="tablist">
              {FILTERS.map((f, i) => (
                <button key={f} type="button" className={`cr-jobs-filter-btn ${i === 0 ? 'is-active' : ''}`} disabled>
                  <span className="cr-jobs-filter-label">{f}</span>
                  <span className="cr-jobs-filter-badge">–</span>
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
                className="cr-jobs-search-input"
                aria-label="Search jobs"
                disabled
              />
            </div>
            {canEdit && (
              <button type="button" className="cr-add-job-btn" onClick={onAddJob} disabled>
                <Plus size={14} />
                <span>Add Job</span>
              </button>
            )}
          </div>
        </header>
        <div className="cr-jobs-panel">
          <div className="cr-jobs-table-wrap">
            <table className="cr-jobs-table">
              <thead>
                <tr>
                  <th className="cr-job-info-col" aria-label="Details" />
                  {TABLE_COLUMNS.map((c) => (
                    <th key={c} style={c === 'Actions' ? { textAlign: 'right' } : undefined}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: 8 }, (_, r) => (
                  <tr key={r}>
                    <td className="cr-job-info-col">
                      <Skeleton variant="circle" width={14} height={14} />
                    </td>
                    {TABLE_COLUMNS.map((c, i) => (
                      <td key={c}>
                        <Skeleton width={i === 4 ? '90%' : i === 6 ? 24 : '65%'} height={12} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
