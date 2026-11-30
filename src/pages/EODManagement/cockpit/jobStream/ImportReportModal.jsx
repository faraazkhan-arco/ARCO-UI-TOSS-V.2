import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  FolderTree,
  Loader2,
  ShieldAlert,
  X,
} from 'lucide-react';
import { Button } from '@components/ui/Button/Button';

import './jobStream.css';

/**
 * Shared Import Report body (KPI summary, Per-Folder Counts, Compatibility Breakdown, Findings).
 * Used by both ImportReportModal and Step 2 of WorkflowReviewModal.
 */
export function ImportReportBody({ report, children = null, onFindingAction = null }) {
  if (!report) return null;

  const renderFinding = (finding) => (
    <div key={finding.id || finding.code} className={`jsv-finding-card is-${finding.severity}`}>
      <div className="jsv-finding-head">
        <span className={`jsv-finding-sev is-${finding.severity}`}>
          {finding.severity === 'unsupported' ? 'Unsupported' : 'Partial'}
        </span>
        <strong>{finding.title}</strong>
        <code>{finding.code}</code>
      </div>
      <p>{finding.description}</p>
      {finding.hint ? (
        <div className="jsv-finding-fix">
          <span className="jsv-finding-hint">How to fix: {finding.hint}</span>
          {finding.action && onFindingAction ? (
            <Button variant="outline" size="sm" onClick={() => onFindingAction(finding.action)}>
              {finding.actionLabel || 'Open'}
            </Button>
          ) : null}
        </div>
      ) : null}
      {finding.affectedJobs?.length > 0 && (
        <div className="jsv-affected-jobs">
          <span>Affected jobs ({finding.affectedJobs.length}):</span>
          <div className="jsv-affected-chips">
            {finding.affectedJobs.map((jobName) => (
              <code key={jobName}>{jobName}</code>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  // findings the server marks as environment problems are listed apart from the ones to fix in the XML
  const findings = report.findings || [];
  const hasEnvironment = findings.some((f) => f.fixIn === 'environment');
  const groups = hasEnvironment
    ? [
        ['Fix in the XML', findings.filter((f) => f.fixIn !== 'environment')],
        ['Fix in the environment', findings.filter((f) => f.fixIn === 'environment')],
      ].filter(([, list]) => list.length > 0)
    : [['', findings]];

  return (
    <div className="jsv-report-body">
      {/* Summary counts */}
      <div className="jsv-report-summary">
        <div className="jsv-report-kpi">
          <span>Folders</span>
          <strong>{report.counts?.totalFolders ?? 0}</strong>
        </div>
        <div className="jsv-report-kpi is-supported">
          <span>Supported Jobs</span>
          <strong>{report.counts?.supported ?? 0}</strong>
        </div>
        <div className="jsv-report-kpi is-partial">
          <span>Partial / Warnings</span>
          <strong>{report.counts?.partial ?? 0}</strong>
        </div>
        <div className="jsv-report-kpi is-unsupported">
          <span>Unsupported</span>
          <strong>{report.counts?.unsupported ?? 0}</strong>
        </div>
      </div>

      {/* Per-folder counts */}
      <section className="jsv-report-section" aria-label="Per-folder counts">
        <h3 className="jsv-report-heading">
          <FolderTree size={15} aria-hidden="true" />
          <span>Per-Folder Counts</span>
        </h3>
        <div className="jsv-report-table-wrap">
          <table className="jsv-report-table">
            <thead>
              <tr>
                <th>Folder</th>
                <th>Jobs</th>
                <th>Supported</th>
                <th>Partial</th>
                <th>Unsupported</th>
              </tr>
            </thead>
            <tbody>
              {(report.folders || []).length > 0 ? (
                report.folders.map((f) => (
                  <tr key={f.folder}>
                    <td>
                      <strong>{f.folder}</strong>
                    </td>
                    <td>{f.jobCount}</td>
                    <td className="is-supported">{f.supportedCount}</td>
                    <td className="is-partial">{f.partialCount}</td>
                    <td className="is-unsupported">{f.unsupportedCount}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="jsv-empty">
                    No folders found in this import.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Supported / Partial / Unsupported capability lists */}
      <section className="jsv-report-section" aria-label="Compatibility summary">
        <h3 className="jsv-report-heading">Compatibility Breakdown</h3>
        <div className="jsv-report-matrix">
          <div className="jsv-matrix-col is-supported">
            <h4>
              <CheckCircle2 size={14} aria-hidden="true" /> Supported
            </h4>
            <ul>
              {(report.supportMatrix?.supported || []).length > 0 ? (
                report.supportMatrix.supported.map((item) => (
                  <li key={item.label}>
                    <span>{item.label}</span>
                    <em>{item.count}</em>
                  </li>
                ))
              ) : (
                <li className="jsv-empty">None</li>
              )}
            </ul>
          </div>
          <div className="jsv-matrix-col is-partial">
            <h4>
              <AlertTriangle size={14} aria-hidden="true" /> Partial
            </h4>
            <ul>
              {(report.supportMatrix?.partial || []).length > 0 ? (
                report.supportMatrix.partial.map((item) => (
                  <li key={item.code || item.label}>
                    <span>{item.label}</span>
                    <em>{item.count}</em>
                  </li>
                ))
              ) : (
                <li className="jsv-empty">None</li>
              )}
            </ul>
          </div>
          <div className="jsv-matrix-col is-unsupported">
            <h4>
              <AlertOctagon size={14} aria-hidden="true" /> Unsupported
            </h4>
            <ul>
              {(report.supportMatrix?.unsupported || []).length > 0 ? (
                report.supportMatrix.unsupported.map((item) => (
                  <li key={item.code || item.label}>
                    <span>{item.label}</span>
                    <em>{item.count}</em>
                  </li>
                ))
              ) : (
                <li className="jsv-empty">None</li>
              )}
            </ul>
          </div>
        </div>
      </section>

      {/* Findings with affected jobs (C4) */}
      <section className="jsv-report-section" aria-label="Findings and affected jobs">
        <h3 className="jsv-report-heading">
          <ShieldAlert size={15} aria-hidden="true" />
          <span>Findings ({report.findings?.length ?? 0})</span>
        </h3>
        {(report.findings || []).length === 0 ? (
          <div className="jsv-report-clean">
            <CheckCircle2 size={16} aria-hidden="true" />
            <span>No issues or unsupported constructs detected. Ready for approval.</span>
          </div>
        ) : (
          <div className="jsv-findings-list">
            {groups.map(([heading, list]) => (
              <div className="jsv-findings-group" key={heading || 'all'}>
                {heading ? (
                  <h4 className="jsv-findings-group-title">
                    {heading} ({list.length})
                  </h4>
                ) : null}
                {list.map(renderFinding)}
              </div>
            ))}
          </div>
        )}
      </section>
      {children}
    </div>
  );
}

/**
 * Post-upload Import Report modal (S2-41 / C4).
 * Shows per-folder counts, supported/partial/unsupported capability lists,
 * and findings with affected jobs. Approve is disabled while unsupported findings exist.
 */
export function ImportReportModal({
  filename,
  report,
  canApprove = false,
  isApproved = false,
  onApprove,
  onClose,
  disablePortal = false,
  extraSection = null,
  onFindingAction = null,
  approveBlockedReason = '',
}) {
  const [approving, setApproving] = useState(false);
  const dialogRef = useRef(null);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  if (!report) return null;

  const hasUnsupported = Boolean(report.hasUnsupported);
  // a newly set-up environment passes why approval must wait (e.g. NODEIDs without a target server) and the section that fixes it
  const needsServers = Boolean(approveBlockedReason);
  const approveDisabled = approving || hasUnsupported || !canApprove || isApproved || needsServers;
  const approveTitle = isApproved
    ? 'Workflow is already approved.'
    : needsServers
      ? approveBlockedReason
    : hasUnsupported
      ? 'Cannot approve while unsupported findings exist.'
      : !canApprove
        ? 'You do not have permission to approve workflows (EOD_SCHEDULER_APPROVE).'
        : 'Approve workflow for execution';

  const handleApproveClick = async () => {
    if (approveDisabled || !onApprove) return;
    setApproving(true);
    try {
      const ok = await onApprove();
      if (ok !== false) onClose?.();
    } finally {
      setApproving(false);
    }
  };

  const layer = (
    <div className="jsv-backdrop" role="presentation">
      <div
        className="jsv-theme jsv-modal jsv-report-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="jsv-import-report-title"
        tabIndex={-1}
        ref={dialogRef}
      >
        <header className="jsv-header">
          <div className="jsv-brand">
            <div className="jsv-logo" aria-hidden="true">
              <FileCheck2 size={20} />
            </div>
            <div className="jsv-titlebox">
              <h2 id="jsv-import-report-title" className="jsv-title">
                Import Report
              </h2>
              <span className="jsv-filechip" title={filename}>
                <span>{filename || report.tableName || 'workflow.xml'}</span>
                <em>{report.counts?.totalJobs ?? 0} jobs</em>
              </span>
            </div>
          </div>

          <div className="jsv-actions">
            <span
              className={`jsv-report-badge ${
                isApproved ? 'is-approved' : hasUnsupported ? 'is-blocked' : 'is-ready'
              }`}
            >
              {isApproved
                ? 'Approved'
                : hasUnsupported
                  ? 'Unsupported Findings — Approval Blocked'
                  : 'Pending Approval'}
            </span>
          </div>
        </header>

        <ImportReportBody report={report} onFindingAction={onFindingAction}>
          {extraSection}
        </ImportReportBody>

        <footer className="jsv-footer jsv-report-footer">
          <div className="jsv-report-footer-note">
            {hasUnsupported ? (
              <span className="is-blocked">
                {(() => {
                  const blockers = (report.findings || []).filter((f) => f.severity === 'unsupported');
                  const env = blockers.filter((f) => f.fixIn === 'environment').length;
                  const xml = blockers.length - env;
                  if (!env) return 'Resolve unsupported findings in the Control-M XML before approving.';
                  return `Blocked by ${xml} XML issue${xml === 1 ? '' : 's'} and ${env} environment issue${env === 1 ? '' : 's'}.`;
                })()}
              </span>
            ) : needsServers && !isApproved ? (
              <span className="is-blocked">
                {approveBlockedReason}
              </span>
            ) : !canApprove && !isApproved ? (
              <span>Approval requires EOD_SCHEDULER_APPROVE permission.</span>
            ) : null}
          </div>
          <div className="jsv-report-footer-actions">
            <Button
              variant="outline"
              size="sm"
              className="jsv-report-close-btn"
              leadingIcon={X}
              onClick={onClose}
              disabled={approving}
            >
              Close
            </Button>
            <Button
              variant="primary"
              size="sm"
              className="jsv-report-approve-btn"
              leadingIcon={approving ? Loader2 : CheckCircle2}
              isLoading={approving}
              disabled={approveDisabled}
              title={approveTitle}
              onClick={handleApproveClick}
            >
              {isApproved ? 'Approved' : 'Approve and Import'}
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );

  if (disablePortal || typeof document === 'undefined') {
    return layer;
  }
  return createPortal(layer, document.body);
}

export default ImportReportModal;
