import { CheckCircle2, Server } from 'lucide-react';
import { Button } from '@components/ui/Button/Button';
import Select from '@components/forms/Select/Select';

/**
 * Target servers of a newly set-up environment, inside the import report: every NODEID of the workflow with the server it runs on.
 * `mapping` = { nodeids: [{ nodeid, mapped }], targets: [{ id, name }], mappings: [{ nodeid, target_id }],
 *               canMap, busy, onMap(nodeid, targetId), onManage() }.
 */
export function ServerMappingSection({ mapping }) {
  const { nodeids = [], targets = [], mappings = [], canMap = false, busy = false, onMap, onManage } = mapping;
  const targetOf = (nodeid) => String(mappings.find((m) => m.nodeid === nodeid)?.target_id ?? '');
  const unmapped = nodeids.filter((n) => !n.mapped).length;
  return (
    <section className="jsv-report-section jsv-server-section" aria-label="Target servers">
      <h3 className="jsv-report-heading">
        <Server size={15} aria-hidden="true" />
        <span>Target servers</span>
        <span className={`jsv-server-count ${unmapped ? 'is-pending' : 'is-done'}`}>
          {unmapped ? `${unmapped} of ${nodeids.length} not mapped` : 'All mapped'}
        </span>
      </h3>
      {targets.length === 0 ? (
        <div className="jsv-server-empty">
          <span>No target server exists yet. Add one, then map the NODEIDs of this workflow to it.</span>
          {onManage ? (
            <Button variant="outline" size="sm" onClick={onManage}>
              Add a target server
            </Button>
          ) : null}
        </div>
      ) : nodeids.length === 0 ? (
        <div className="jsv-report-clean">
          <CheckCircle2 size={16} aria-hidden="true" />
          <span>This workflow has no NODEID to map.</span>
        </div>
      ) : (
        <div className="jsv-report-table-wrap">
          <table className="jsv-report-table">
            <thead>
              <tr>
                <th>NODEID</th>
                <th>Target server</th>
              </tr>
            </thead>
            <tbody>
              {nodeids.map((n) => (
                <tr key={n.nodeid}>
                  <td>
                    <strong>{n.nodeid}</strong>
                  </td>
                  <td>
                    <Select
                      value={targetOf(n.nodeid)}
                      onChange={(val) => onMap?.(n.nodeid, val)}
                      width="260px"
                      className="cr-run-switch-select"
                      placeholder="Choose a target server…"
                      disabled={!canMap || busy}
                      options={targets.map((t) => ({ value: String(t.id), label: t.name }))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {onManage && targets.length > 0 ? (
        <button type="button" className="jsv-server-link" onClick={onManage}>
          Manage target servers
        </button>
      ) : null}
    </section>
  );
}
