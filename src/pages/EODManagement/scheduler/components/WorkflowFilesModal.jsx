import { Check, CheckCircle2, FileCode, Info, ShieldAlert, Trash } from 'lucide-react';
import { Button } from '@components/ui/Button/Button';
import { AdminModal } from '@components/ui/AdminModal/AdminModal';

const when = (iso) =>
  iso
    ? new Date(iso).toLocaleString([], {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : '—';

/**
 * Every Control-M XML uploaded to this environment. Exactly one is active (the one the engine, the schedule and "Run all now" use); an upload
 * only adds a file, it never switches the active one. Only a file that is not active can be deleted.
 */
export function WorkflowFilesModal({
  isOpen,
  onClose,
  files = [],
  canManage,
  canRun,
  busy,
  onActivate,
  onDelete,
}) {
  return (
    <AdminModal
      title="Workflow files in this environment"
      isOpen={isOpen}
      onClose={onClose}
      size="xl"
      footer={
        <div className="eodw-files-footer">
          <span className="eodsch-muted">
            {files.length} {files.length === 1 ? 'file' : 'files'} stored
          </span>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="eodsch-table-wrap eodw-files-wrap">
        <table className="eodsch-table eodw-files-table">
          <thead>
            <tr>
              <th>File</th>
              <th>Uploaded</th>
              <th>Last edited</th>
              <th>Approval</th>
              <th>Status</th>
              {canManage ? <th style={{ textAlign: 'right' }}>Actions</th> : null}
            </tr>
          </thead>
          <tbody>
            {files.map((f) => (
              <tr key={f.id} data-selected={f.active}>
                <td>
                  <div className="eodw-file-cell">
                    <span className={`eodw-file-icon ${f.active ? 'is-active' : ''}`} aria-hidden="true">
                      <FileCode size={15} />
                    </span>
                    <div className="eodw-file-name-wrap">
                      <strong className="eodw-file-name" title={f.filename}>
                        {f.filename}
                      </strong>
                    </div>
                  </div>
                </td>
                <td className="eodw-date-cell">
                  <div>{when(f.uploaded_at)}</div>
                  <div className="eodsch-muted">by {f.uploaded_by || 'unknown'}</div>
                </td>
                <td className="eodw-date-cell">
                  {f.edited_at ? (
                    <>
                      <div>{when(f.edited_at)}</div>
                      <div className="eodsch-muted">by {f.edited_by || 'unknown'}</div>
                    </>
                  ) : (
                    <span className="eodsch-muted">—</span>
                  )}
                </td>
                <td>
                  {f.approval_recorded ? (
                    <div
                      className="eodw-approval-cell"
                      title="An approval is recorded for this file. It only counts while the file, settings and targets are unchanged."
                    >
                      <span className="eodw-approval-pill is-approved">
                        <CheckCircle2 size={12} aria-hidden="true" />
                        Approved
                      </span>
                      <span className="eodsch-muted">by {f.approved_by || 'unknown'}</span>
                    </div>
                  ) : (
                    <span className="eodw-approval-pill is-pending">
                      <ShieldAlert size={12} aria-hidden="true" />
                      Not approved
                    </span>
                  )}
                </td>
                <td>
                  {f.active ? (
                    <span className="eodsch-chip eodsch-tone-good">Active</span>
                  ) : (
                    <span className="eodsch-chip eodsch-tone-idle">Stored</span>
                  )}
                </td>
                {canManage ? (
                  <td style={{ textAlign: 'right' }}>
                    <div className="eodw-files-actions">
                      {!f.active ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            leadingIcon={Check}
                            disabled={busy || !canRun}
                            title={!canRun ? 'A run is in progress in this environment' : 'Set as active workflow'}
                            data-native-tooltip="true"
                            onClick={() => onActivate(f)}
                          >
                            Make active
                          </Button>
                          <button
                            type="button"
                            className="btn sm danger"
                            disabled={busy}
                            title="Delete workflow file"
                            aria-label={`Delete ${f.filename}`}
                            data-native-tooltip="true"
                            onClick={() => onDelete(f)}
                          >
                            <Trash size={12} />
                          </button>
                        </>
                      ) : (
                        <span className="eodsch-muted eodw-active-hint">Currently active</span>
                      )}
                    </div>
                  </td>
                ) : null}
              </tr>
            ))}
            {!files.length ? (
              <tr>
                <td colSpan={canManage ? 6 : 5} className="eodsch-muted" style={{ textAlign: 'center', padding: '28px 16px' }}>
                  Nothing has been uploaded yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="eodw-files-note">
        <Info size={14} aria-hidden="true" />
        <span>
          Uploading adds a file here; it does not change which workflow runs. Make a file active to review, approve and run it.
        </span>
      </div>
    </AdminModal>
  );
}
