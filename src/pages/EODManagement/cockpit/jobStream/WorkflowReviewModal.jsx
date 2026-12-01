import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Database,
  FileCode,
  FolderOpen,
  FolderTree,
  GitFork,
  Layers,
  Loader2,
  MoveDown,
  MoveRight,
  Repeat,
  RotateCcw,
  Upload,
  Workflow,
  X,
} from 'lucide-react';
import { Button } from '@components/ui/Button/Button';
import { buildJobStream, listFolders, parseControlMJobs } from './controlmStream';
import { StreamFlow } from './StreamFlow';
import { StreamDrawer } from './StreamDrawer';

import './jobStream.css';

const kb = (n) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`);

function Stat({ icon: Icon, tone, label, value }) {
  return (
    <div className={`jsv-stat jsv-stat-${tone}`}>
      <Icon size={14} aria-hidden="true" />
      <span>{label}:</span>
      <strong>{value}</strong>
    </div>
  );
}

/**
 * Review step shown in a dialog right after an XML file is chosen: every folder and job of the file as a flow,
 * sequential and parallel steps side by side. Nothing is uploaded until "Approve" is clicked.
 *
 * @param {File} file
 * @param {() => void} onReject                discard the file
 * @param {() => Promise<boolean>} onApprove   runs the existing upload; resolves true when it worked
 */
export function WorkflowReviewModal({
  file,
  initialData = null,
  filename = '',
  onReject,
  onApprove,
  onNext = null,
}) {
  const [state, setState] = useState(() =>
    initialData
      ? { status: 'ready', data: initialData, error: '' }
      : { status: 'loading', data: null, error: '' },
  );
  const [direction, setDirection] = useState('LR');
  const [selectedId, setSelectedId] = useState(null);
  const [folder, setFolder] = useState(null); // null = the whole file
  const [resetKey, setResetKey] = useState(0);
  const [importing, setImporting] = useState(false);
  const dialogRef = useRef(null);

  // read and parse in the browser; the file is not sent anywhere yet
  useEffect(() => {
    if (initialData) {
      setState({ status: 'ready', data: initialData, error: '' });
      return undefined;
    }
    if (!file) return undefined;
    let live = true;
    (async () => {
      try {
        const text = await file.text();
        const data = parseControlMJobs(text);
        if (live) setState({ status: 'ready', data, error: '' });
      } catch (err) {
        if (live)
          setState({
            status: 'error',
            data: null,
            error: err.message || 'Failed to read the file.',
          });
      }
    })();
    return () => {
      live = false;
    };
  }, [file, initialData]);

  const folders = useMemo(() => (state.data ? listFolders(state.data) : []), [state.data]);
  const graph = useMemo(
    () => (state.data ? buildJobStream(state.data, { direction, folder }) : null),
    [state.data, direction, folder],
  );
  const chooseFolder = useCallback((path) => {
    setFolder(path);
    setSelectedId(null);
  }, []);

  const selected = useMemo(
    () => (graph && selectedId ? graph.nodes.find((n) => n.id === selectedId) || null : null),
    [graph, selectedId],
  );

  // the page behind stays where it is; Esc closes the details panel first
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && selectedId) {
        setSelectedId(null);
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selectedId]);

  const handleSelect = useCallback((id) => setSelectedId(id), []);

  const approve = async () => {
    setImporting(true);
    try {
      await onApprove();
    } finally {
      setImporting(false);
    }
  };

  const stats = graph?.stats;
  const displayName = file?.name || filename || state.data?.tableName || 'workflow.xml';

  const layer = (
    <div className="jsv-backdrop" role="presentation">
      <div
        className="jsv-theme jsv-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="jsv-title"
        tabIndex={-1}
        ref={dialogRef}
      >
        <header className="jsv-header">
          <div className="jsv-brand">
            <div className="jsv-logo" aria-hidden="true">
              <Workflow size={20} />
            </div>
            <div className="jsv-titlebox">
              <h2 id="jsv-title" className="jsv-title">
                Review workflow
              </h2>
              <span className="jsv-filechip" title={displayName}>
                <FileCode size={14} />
                <span>{displayName}</span>
                {file?.size != null ? <em>{kb(file.size)}</em> : null}
              </span>
            </div>
          </div>

          <div className="jsv-actions">
            <div className="jsv-toggle" role="group" aria-label="Flow direction">
              <button
                type="button"
                className={direction === 'LR' ? 'is-on' : ''}
                onClick={() => setDirection('LR')}
                aria-pressed={direction === 'LR'}
              >
                <MoveRight size={14} /> Horizontal
              </button>
              <button
                type="button"
                className={direction === 'TB' ? 'is-on' : ''}
                onClick={() => setDirection('TB')}
                aria-pressed={direction === 'TB'}
              >
                <MoveDown size={14} /> Vertical
              </button>
            </div>
            <Button
              variant="outline"
              size="sm"
              leadingIcon={RotateCcw}
              onClick={() => setResetKey((k) => k + 1)}
              disabled={state.status !== 'ready'}
            >
              Reset layout
            </Button>
          </div>
        </header>

        {stats && (
          <div className="jsv-statsbar" aria-label="Workflow summary">
            <div className="jsv-stat jsv-stat-table">
              <Database size={14} aria-hidden="true" />
              <strong>{graph.tableName || displayName}</strong>
              {graph.dataCenter ? <em>{graph.dataCenter}</em> : null}
            </div>
            <span className="jsv-sep" />
            <Stat icon={Activity} tone="primary" label="Total jobs" value={stats.totalJobs} />
            <Stat icon={FolderTree} tone="info" label="Folders" value={stats.folders} />
            <Stat
              icon={Layers}
              tone="primary"
              label="Max depth"
              value={`${stats.maxDepth} levels`}
            />
            <Stat icon={Workflow} tone="primary" label="Stages" value={stats.stages} />
            <Stat
              icon={GitFork}
              tone="success"
              label="Widest parallel"
              value={stats.widestParallel}
            />
            <Stat
              icon={GitFork}
              tone="success"
              label="Condition links"
              value={stats.conditionLinks}
            />
            {stats.cyclicJobs > 0 && (
              <Stat icon={Repeat} tone="info" label="Cyclic" value={stats.cyclicJobs} />
            )}
            {stats.criticalJobs > 0 && (
              <Stat icon={AlertCircle} tone="warning" label="Critical" value={stats.criticalJobs} />
            )}
            {stats.unresolvedConditions > 0 && (
              <Stat
                icon={AlertTriangle}
                tone="warning"
                label="Conditions set outside this file"
                value={stats.unresolvedConditions}
              />
            )}
          </div>
        )}

        {state.status === 'loading' && (
          <div className="jsv-center" role="status">
            <Loader2 size={22} className="jsv-spin" /> Reading the file…
          </div>
        )}

        {state.status === 'error' && (
          <div className="jsv-center">
            <div className="jsv-error" role="alert">
              <AlertTriangle size={20} />
              <div>
                <strong>This file cannot be reviewed.</strong>
                <p>{state.error}</p>
              </div>
              <Button variant="outline" size="sm" onClick={onReject}>
                Try another file
              </Button>
            </div>
          </div>
        )}

        {state.status === 'ready' && graph && (
          <div className="jsv-body">
            <nav className="jsv-folders" aria-label="Folders">
              <div className="jsv-folders-title">Folders</div>
              <button
                type="button"
                className={`jsv-folder-item${folder === null ? ' is-active' : ''}`}
                onClick={() => chooseFolder(null)}
                aria-current={folder === null ? 'true' : undefined}
              >
                <FolderTree size={14} aria-hidden="true" />
                <span className="jsv-folder-name">All folders</span>
                <em title="Folders in this workflow">{folders.length}</em>
              </button>
              {folders.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  className={`jsv-folder-item${folder === f.path ? ' is-active' : ''}`}
                  style={{ paddingLeft: 10 + (f.level - 1) * 14 }}
                  onClick={() => chooseFolder(f.path)}
                  aria-current={folder === f.path ? 'true' : undefined}
                  title={f.path}
                >
                  <FolderOpen size={14} aria-hidden="true" />
                  <span className="jsv-folder-name">{f.name}</span>
                  <em title="Jobs in this folder">{f.count}</em>
                </button>
              ))}
            </nav>
            <StreamFlow
              graph={graph}
              direction={direction}
              selectedId={selectedId}
              onSelect={handleSelect}
              resetKey={resetKey}
              animated={false}
            />
            <StreamDrawer
              job={selected?.job && !selected.job.isFolder ? selected.job : null}
              folder={
                selected?.kind === 'folder'
                  ? selected.synthetic || {
                      name: selected.job.name,
                      fullPath: selected.job.folder,
                      level: selected.job.folderPath.length || 1,
                    }
                  : null
              }
              onClose={() => setSelectedId(null)}
            />
          </div>
        )}
        <footer className="jsv-footer jsv-report-footer">
          <div className="jsv-report-footer-note">
            Compatibility (supported, partial, unsupported) is checked by the server once the file
            is uploaded.
          </div>
          <div className="jsv-report-footer-actions">
            <Button
              variant="outline"
              size="sm"
              leadingIcon={X}
              onClick={onReject}
              disabled={importing}
            >
              {onNext ? 'Close' : 'Reject'}
            </Button>
            {onNext ? (
              <Button
                variant="primary"
                size="sm"
                trailingIcon={ArrowRight}
                disabled={state.status !== 'ready'}
                onClick={onNext}
              >
                Next
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                leadingIcon={importing ? Loader2 : Upload}
                isLoading={importing}
                disabled={state.status !== 'ready'}
                title="Upload and validate this workflow on the server"
                onClick={approve}
              >
                Import Workflow
              </Button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );

  return createPortal(layer, document.body);
}

export default WorkflowReviewModal;
