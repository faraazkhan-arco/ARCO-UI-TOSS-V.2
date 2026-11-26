import { useEffect, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Calendar, Check, Code, Copy, ShieldAlert, Terminal, X } from 'lucide-react';

/** Details for the clicked job. Only open while a job is selected; there is no permanent side panel. */
export function StreamDrawer({ job, folder, onClose }) {
  const [copied, setCopied] = useState(false);
  const closeRef = useRef(null);

  useEffect(() => {
    if (job || folder) closeRef.current?.focus();
  }, [job, folder]);

  if (!job && !folder) return null;

  if (!job) {
    return (
      <aside className="jsv-drawer" role="dialog" aria-label={`Folder ${folder.name}`}>
        <header className="jsv-drawer-head">
          <div>
            <span className="jsv-badge jsv-badge-info">FOLDER</span>
            <h2>{folder.name}</h2>
          </div>
          <button type="button" className="jsv-icon-btn" onClick={onClose} aria-label="Close details" ref={closeRef}>
            <X size={18} />
          </button>
        </header>
        <div className="jsv-drawer-body">
          <div className="jsv-section">
            <div className="jsv-section-title">Properties</div>
            <div className="jsv-grid2">
              <div>
                <span>Path</span>
                <b>{folder.fullPath}</b>
              </div>
              <div>
                <span>Nesting depth</span>
                <b className="jsv-info">Level {folder.level}</b>
              </div>
            </div>
          </div>
        </div>
      </aside>
    );
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(job.rawXml);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard may be blocked */
    }
  };

  return (
    <aside className="jsv-drawer" role="dialog" aria-label={`Job ${job.name}`}>
      <header className="jsv-drawer-head">
        <div>
          <div className="jsv-drawer-tags">
            <span className="jsv-badge jsv-badge-primary">{job.tasktype}</span>
            {job.critical && (
              <span className="jsv-badge jsv-badge-warning">
                <ShieldAlert size={11} /> Critical
              </span>
            )}
          </div>
          <h2 title={job.name}>{job.name}</h2>
        </div>
        <button type="button" className="jsv-icon-btn" onClick={onClose} aria-label="Close details" ref={closeRef}>
          <X size={18} />
        </button>
      </header>

      <div className="jsv-drawer-body">
        <div className="jsv-section">
          <div className="jsv-section-title">Properties</div>
          <div className="jsv-grid2">
            <div>
              <span>Application</span>
              <b>{job.application || '—'}</b>
            </div>
            <div>
              <span>Nesting depth</span>
              <b className="jsv-info">Level {job.folderPath.length || 1}</b>
            </div>
            <div>
              <span>Folder</span>
              <b title={job.folder}>{job.folder || '—'}</b>
            </div>
            <div>
              <span>Priority</span>
              <b>{job.priority}</b>
            </div>
            <div>
              <span>Run as</span>
              <b>{job.runAs || '—'}</b>
            </div>
            <div>
              <span>Agent node</span>
              <b>{job.nodeid || '—'}</b>
            </div>
          </div>
          {job.cyclic && (
            <div className="jsv-cyclic">
              <Calendar size={13} /> Cyclic job
            </div>
          )}
        </div>

        {job.cmd && (
          <div className="jsv-section">
            <div className="jsv-section-title">
              <Terminal size={13} className="jsv-success" /> Execution command
            </div>
            <div className="jsv-code jsv-success">$ {job.cmd}</div>
          </div>
        )}

        <div className="jsv-section">
          <div className="jsv-section-title">
            <ArrowDownLeft size={13} className="jsv-primary" /> IN conditions ({job.inConditions.length})
          </div>
          {job.inConditions.length === 0 ? (
            <div className="jsv-empty">No incoming prerequisites (runs freely)</div>
          ) : (
            job.inConditions.map((c, i) => (
              // eslint-disable-next-line react/no-array-index-key
              <div key={i} className="jsv-cond">
                <span title={c.name}>{c.name}</span>
                <em className="jsv-badge jsv-badge-primary">{c.sign}</em>
              </div>
            ))
          )}
        </div>

        <div className="jsv-section">
          <div className="jsv-section-title">
            <ArrowUpRight size={13} className="jsv-success" /> OUT conditions / triggers ({job.outConditions.length})
          </div>
          {job.outConditions.length === 0 ? (
            <div className="jsv-empty">No outgoing conditions</div>
          ) : (
            job.outConditions.map((c, i) => (
              // eslint-disable-next-line react/no-array-index-key
              <div key={i} className="jsv-cond">
                <span title={c.name}>{c.name}</span>
                <em className={`jsv-badge ${c.code === 'NOTOK' ? 'jsv-badge-danger' : 'jsv-badge-success'}`}>ON {c.code || 'OK'}</em>
              </div>
            ))
          )}
        </div>

        {job.rawXml ? (
          <div className="jsv-section">
            <div className="jsv-section-head">
              <div className="jsv-section-title">
                <Code size={13} className="jsv-info" /> Control-M XML
              </div>
              <button type="button" className="jsv-mini-btn" onClick={copy}>
                {copied ? <Check size={12} /> : <Copy size={12} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="jsv-pre">{job.rawXml}</pre>
          </div>
        ) : null}
      </div>
    </aside>
  );
}

export default StreamDrawer;
