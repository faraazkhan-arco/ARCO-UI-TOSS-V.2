import { memo } from 'react';
import { BaseEdge, EdgeLabelRenderer, Handle, Position, getBezierPath } from '@xyflow/react';
import { AlertTriangle, Clock, FolderTree, Layers, Loader2, Play, Repeat, Terminal } from 'lucide-react';
import { normalizeJobState } from '../cockpitUtils';
import { AlertTriangle, Clock, FolderTree, Hourglass, Layers, Loader2, Play, Repeat, Terminal } from 'lucide-react';
import { JobStateBadge } from '../JobStateBadge';
import { jobState, stateInfo, waitingSummary } from '../jobStates';

const priorityBadge = (p) =>
  p === '1' || p === 'AA' ? (
    <span className="jsv-badge jsv-badge-danger">P1</span>
  ) : (
    <span className="jsv-badge jsv-badge-neutral">P{p}</span>
  );

/** A run status as a tone: only shown when the job carries one (the Flow tab). */
export function statusTone(status) {
  return normalizeJobState(status).tone;
}

const seconds = (n) => {
  if (n == null || Number.isNaN(Number(n))) return '';
  const v = Math.round(Number(n));
  if (v < 60) return `${v}s`;
  return `${Math.floor(v / 60)}m ${v % 60}s`;
};

/** A command / dummy job. */
export const JobNode = memo(function JobNode({ data, selected, targetPosition, sourcePosition }) {
  const { job, dim, onPlay, playBusy, playTitle } = data;
  const normalized = job.status ? normalizeJobState(job) : null;
  const tone = normalized ? normalized.tone : null;
  const statusText = normalized ? normalized.label : job.status;
  const stateKey = job.status || job.state ? jobState(job) : null;
  const tone = stateKey ? stateInfo(stateKey).tone : job.status ? statusTone(job.status) : null;
  const waitLine = stateKey === 'waiting' || stateKey === 'planned' ? waitingSummary(job) : '';
  const duration = seconds(job.durationSeconds);
  return (
    <div
      className={`jsv-job${selected ? ' is-selected' : ''}${job.critical ? ' is-critical' : ''}${dim ? ' is-dim' : ''}${tone ? ` tone-${tone}` : ''}`}
    >
      <Handle type="target" position={targetPosition || Position.Left} className="jsv-handle jsv-handle-in" isConnectable={false} />

      {job.critical && (
        <div className="jsv-ribbon jsv-ribbon-warning">
          <AlertTriangle size={10} />
          Critical Path
        </div>
      )}

      <div className="jsv-card-head">
        <div className="jsv-card-type">
          <span className="jsv-icon-box jsv-icon-primary">
            <Terminal size={14} />
          </span>
          <span>{job.tasktype}</span>
        </div>
        <div className="jsv-card-badges">
          {job.status ? (
            <span className={`jsv-status jsv-status-${tone}`} title={statusText}>
              {statusText}
            </span>
          {stateKey ? (
            <JobStateBadge job={job} size="xs" />
          ) : job.status ? (
            <span className={`jsv-status jsv-status-${tone}`}>{job.status}</span>
          ) : null}
          {job.cyclic && (
            <span className="jsv-badge jsv-badge-info" title="Cyclic job">
              <Repeat size={10} />
              Cyclic
            </span>
          )}
          {!job.status && job.priority ? priorityBadge(job.priority) : null}
        </div>
      </div>

      <div className="jsv-card-body">
        <div className="jsv-card-name">
          {job.name}
        </div>
        <div className="jsv-card-path">
          <span aria-hidden="true">📁</span>
          <span>{job.folder || '—'}</span>
        </div>
        {job.cmd ? (
          <div className="jsv-cmd">
            $ {job.cmd}
          </div>
        ) : null}
        {waitLine ? (
          <div className="jsv-waiting" title={waitLine}>
            <Hourglass size={10} aria-hidden="true" />
            <span>{waitLine}</span>
          </div>
        ) : null}
      </div>

      <div className="jsv-card-foot">
        {duration ? (
          <span className="jsv-duration" title="Execution duration">
            <Clock size={10} /> {duration}
          </span>
        ) : null}
        {job.inConditions.length > 0 && (
          <span title={`${job.inConditions.length} IN conditions`}>
            IN: <strong>{job.inConditions.length}</strong>
          </span>
        )}
        {job.outConditions.length > 0 && (
          <span title={`${job.outConditions.length} OUT conditions`}>
            OUT: <strong>{job.outConditions.length}</strong>
          </span>
        )}
        {onPlay ? (
          <button
            type="button"
            className="jsv-play nodrag"
            title={playTitle || `Run ${job.name}`}
            aria-label={`Run ${job.name}`}
            disabled={playBusy}
            onClick={(e) => {
              e.stopPropagation();
              onPlay();
            }}
          >
            {playBusy ? <Loader2 size={11} className="jsv-spin" /> : <Play size={11} fill="currentColor" />}
          </button>
        ) : null}
      </div>

      <Handle type="source" position={sourcePosition || Position.Right} className="jsv-handle jsv-handle-out" isConnectable={false} />
    </div>
  );
});

/** A folder: a SMART table from the file, or a workflow / wrapper folder the jobs sit in. */
export const FolderNode = memo(function FolderNode({ data, selected, targetPosition, sourcePosition }) {
  const { job, synthetic, dim } = data;
  const name = job ? job.name : synthetic.name;
  const path = job ? job.folder : synthetic.fullPath;
  const level = job ? job.folderPath.length || 1 : synthetic.level;
  return (
    <div className={`jsv-folder${selected ? ' is-selected' : ''}${dim ? ' is-dim' : ''}`}>
      <Handle type="target" position={targetPosition || Position.Left} className="jsv-handle jsv-handle-folder" isConnectable={false} />
      <div className="jsv-ribbon jsv-ribbon-info">
        <Layers size={10} />
        Level {level} Folder
      </div>
      <div className="jsv-card-head jsv-folder-head">
        <span className="jsv-icon-box jsv-icon-info jsv-icon-lg">
          <FolderTree size={16} />
        </span>
        <div className="jsv-folder-title">
          <div className="jsv-folder-kind">{job ? 'SMART FOLDER' : 'FOLDER'}</div>
          <div className="jsv-card-name" title={name}>
            {name}
          </div>
        </div>
      </div>
      <div className="jsv-card-body">
        <div className="jsv-folder-path" title={path}>
          <b>Path:</b> {path}
        </div>
      </div>
      <div className="jsv-card-foot jsv-card-foot-folder">
        {job && job.inConditions.length > 0 && <span>IN: {job.inConditions.length}</span>}
        {job && job.outConditions.length > 0 && <span className="jsv-info">OUT: {job.outConditions.length}</span>}
      </div>
      <Handle type="source" position={sourcePosition || Position.Right} className="jsv-handle jsv-handle-folder" isConnectable={false} />
    </div>
  );
});

/** A dependency: animated, with the condition name as a pill when the file names one. Hierarchy lines stay quiet. */
export function StreamEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, markerEnd }) {
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });

  if (data?.kind === 'contains') {
    return <BaseEdge id={id} path={path} className={`jsv-edge-contains${data?.muted ? ' is-muted' : ''}`} markerEnd={markerEnd} />;
  }

  const tone = data?.muted ? 'neutral' : data?.isNotOk ? 'danger' : data?.isOk ? 'success' : 'neutral';
  const name = data?.conditionName || '';
  return (
    <>
      <path d={path} fill="none" className={`jsv-edge-glow jsv-edge-glow-${tone}${data?.idle ? ' is-idle' : ''}`} />
      <BaseEdge id={id} path={path} markerEnd={markerEnd} className={`jsv-edge jsv-edge-${tone}${data?.idle ? ' is-idle' : ''}`} />
      {name ? (
        <EdgeLabelRenderer>
          <div
            style={{ position: 'absolute', transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`, pointerEvents: 'all' }}
            className="nodrag nopan"
          >
            <div
              className={`jsv-pill jsv-pill-${tone}`}
              title={`Condition: ${name} (${data?.isNotOk ? 'ON NOTOK' : data?.isOk ? 'ON OK' : 'ON SUCCESS'})`}
            >
              <span className="jsv-pill-dot" />
              <span className="jsv-pill-text">{name}</span>
            </div>
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}
