import { Check, FileSearch, Rocket, Server, Upload } from 'lucide-react';
import { Button } from '@components/ui/Button/Button';

/**
 * The first-run checklist of a newly created environment: upload the XML, review it, connect the target servers, approve.
 * Shows what is done, what is next, and one button for the next step.
 *
 * props: uploaded, serversReady, approved (booleans), unmapped (NODEIDs still without a server), hasTargets,
 *        canUpload, uploading, onUpload, onReview, onConnect
 */
export function SetupProgress({
  uploaded,
  serversReady,
  approved,
  unmapped = 0,
  hasTargets = true,
  canUpload = false,
  uploading = false,
  onUpload,
  onReview,
  onConnect,
}) {
  const steps = [
    { key: 'upload', label: 'Upload XML', Icon: Upload, done: uploaded },
    { key: 'review', label: 'Review import report', Icon: FileSearch, done: uploaded && approved },
    { key: 'servers', label: 'Connect target servers', Icon: Server, done: uploaded && serversReady },
    { key: 'approve', label: 'Approve and run', Icon: Rocket, done: approved },
  ];
  const current = steps.findIndex((s) => !s.done);

  let hint = 'Upload a Control-M XML file to start.';
  let action = null;
  if (!uploaded) {
    action = canUpload ? (
      <Button variant="primary" size="sm" leadingIcon={Upload} isLoading={uploading} onClick={onUpload}>
        Upload XML
      </Button>
    ) : null;
  } else if (!serversReady) {
    hint = hasTargets
      ? `${unmapped} NODEID${unmapped === 1 ? '' : 's'} still need a target server.`
      : 'No target server exists yet. Add one and map the workflow to it.';
    action = (
      <>
        <Button variant="primary" size="sm" leadingIcon={Server} onClick={onReview}>
          Review and connect servers
        </Button>
        <Button variant="outline" size="sm" onClick={onConnect}>
          Open target servers
        </Button>
      </>
    );
  } else if (!approved) {
    hint = 'Servers are connected. Review the import report and approve the workflow.';
    action = (
      <Button variant="primary" size="sm" leadingIcon={FileSearch} onClick={onReview}>
        Review and approve
      </Button>
    );
  }

  return (
    <div className="cr-setup" role="region" aria-label="Environment setup">
      <ol className="cr-setup-steps">
        {steps.map((s, i) => (
          <li
            key={s.key}
            className={`cr-setup-step${s.done ? ' is-done' : ''}${i === current ? ' is-current' : ''}`}
            aria-current={i === current ? 'step' : undefined}
          >
            <span className="cr-setup-dot" aria-hidden="true">
              {s.done ? <Check size={13} /> : <s.Icon size={13} />}
            </span>
            <span className="cr-setup-label">{s.label}</span>
          </li>
        ))}
      </ol>
      <div className="cr-setup-next">
        <span className="cr-setup-hint">{hint}</span>
        <div className="cr-setup-actions">{action}</div>
      </div>
    </div>
  );
}
