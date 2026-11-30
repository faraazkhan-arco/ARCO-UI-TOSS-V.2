import { useEffect, useState, useCallback, useMemo } from 'react';
import { RefreshCw, Search, X } from 'lucide-react';
import { eodSchedulerService as svc } from '@services/eodSchedulerService';
import { formatFullDateTime } from '../scheduler/schedulerModel';
import { RunDetailModal } from './RunDetailModal';
import { useScrollRange, ScrollRangeFooter } from './ScrollRange';
import { HistorySkeleton } from './HistorySkeleton';
import { Button } from '@components/ui/Button/Button';

const COLUMNS = ['RUN ID', 'WORKFLOW NAME', 'STATUS', 'STARTED', 'ENDED', 'DURATION', 'STARTED BY', 'ACTION'];

export function WorkflowHistoryTable({ env, folderName }) {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewingRunId, setViewingRunId] = useState(null);
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^#/, '');
    if (!q) return history;
    return history.filter((h) =>
      [h.status, h.name || folderName, h.run_id].some((v) =>
        String(v ?? '')
          .toLowerCase()
          .includes(q),
      ),
    );
  }, [history, query, folderName]);
  const range = useScrollRange(filtered.length, `${folderName}|${query}`);

  const fetchHistory = useCallback(async () => {
    if (!env || !folderName) return;
    setLoading(true);
    try {
      const data = await svc.getWorkflowHistory(env, folderName, 50);
      setHistory(data || []);
    } catch (err) {
      console.warn('Failed to load workflow history', err);
    } finally {
      setLoading(false);
    }
  }, [env, folderName]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  return (
    <div className="cr-history-container">
      <div className="cr-history-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <span className="cr-history-sub">
            Workflow history of <strong>{folderName}</strong>
          </span>
        </div>
        <div className="cr-history-header-actions">
        <div className="cr-jobs-search-wrap eodsch-search-control">
          <Search size={14} className="cr-search-icon" />
          <input
            type="text"
            placeholder="Search status, workflow name or run id..."
            aria-label="Search history"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="cr-jobs-search-input"
          />
          {query ? (
            <button
              type="button"
              className="cr-jobs-search-clear"
              aria-label="Clear history search"
              onClick={() => setQuery('')}
            >
              <X size={13} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <Button
          variant="ghost"
          size="sm"
          leadingIcon={RefreshCw}
          className="cr-refresh-btn"
          title="Refresh"
          aria-label="Refresh history"
          disabled={loading}
          onClick={fetchHistory}
        />
        </div>
      </div>

      <div className="cr-history-table-card">
        {loading ? (
          <HistorySkeleton columns={COLUMNS} />
        ) : history.length === 0 ? (
          <div className="cr-history-empty" style={{ padding: '32px 16px', textAlign: 'center' }}>
            <p>No historical runs found for workflow {folderName}.</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="cr-history-empty" style={{ padding: '32px 16px', textAlign: 'center' }}>
            <p>No runs match {`"${query}"`}.</p>
          </div>
        ) : (
          <div className="cr-history-scroll" ref={range.ref}>
          <table className="cr-history-table">
            <thead>
              <tr>
                <th>RUN ID</th>
                <th>WORKFLOW NAME</th>
                <th>STATUS</th>
                <th>STARTED</th>
                <th>ENDED</th>
                <th>DURATION</th>
                <th>STARTED BY</th>
                <th style={{ textAlign: 'right' }}>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((h, idx) => {
                const status = h.status || 'Unknown';
                return (
                  <tr key={idx}>
                    <td>
                      <span className="cr-hist-run-id">#{h.run_id}</span>
                    </td>
                    <td>
                      <span style={{ fontWeight: 600, color: 'var(--c-primary, #005a36)' }}>
                        {h.name || folderName}
                      </span>
                    </td>
                    <td>
                      <span className={`cr-status-badge ${status.toLowerCase().replace(/\s+/g, '-')}`}>
                        {status}
                      </span>
                    </td>
                    <td className="mono">{formatFullDateTime(h.started)}</td>
                    <td className="mono">{formatFullDateTime(h.ended, status === 'RUNNING' ? 'Running' : '—')}</td>
                    <td className="mono">{h.duration !== null ? `${h.duration}s` : '—'}</td>
                    <td>{h.started_by || 'scheduler'}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="cr-btn sm outline"
                        onClick={() => setViewingRunId(h.run_id)}
                        title="View complete run info, jobs table, and execution logs"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
        {!loading ? <ScrollRangeFooter range={range} label="runs" /> : null}
      </div>

      {/* ── Complete Run Detail & Logs Popup Modal ── */}
      <RunDetailModal
        isOpen={Boolean(viewingRunId)}
        runId={viewingRunId}
        env={env}
        onClose={() => setViewingRunId(null)}
      />
    </div>
  );
}
