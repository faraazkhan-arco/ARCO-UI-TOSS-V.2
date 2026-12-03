import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Controls,
  ControlButton,
  MiniMap,
  Position,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';
import { Lock, Maximize2, Unlock } from 'lucide-react';
import { FolderNode, JobNode, StreamEdge } from './StreamNodes';
import { normalizeJobState } from '../cockpitUtils';

import '@xyflow/react/dist/style.css';
import './jobStream.css';

const nodeTypes = { jobNode: JobNode, folderNode: FolderNode };
const edgeTypes = { stream: StreamEdge };

const FIT_PADDING = { top: 0.08, left: 0.08, bottom: 0.08, right: 0.08 };
const miniMapNodeColor = (n) => {
  if (n.type === 'folderNode') return '#94a3b8';
  return normalizeJobState(n.data?.job).miniMapColor;
};

function Canvas({
  graph,
  direction,
  selectedId,
  onSelect,
  dimmed,
  followId,
  onPlayJob,
  playBusyId,
  playBlockedReason,
  stats = [],
  resetKey = 0,
  onFullscreen = null,
}) {
  const { setCenter, getZoom, fitView } = useReactFlow();
  const nodesInitialized = useNodesInitialized();
  const [locked, setLocked] = useState(false);
  const pendingFitKeyRef = useRef('');

  const structureKey = useMemo(() => `${direction}|${graph.nodes.map((n) => n.id).join(',')}`, [graph, direction]);

  const initialNodes = useMemo(() => {
    const horizontal = direction === 'LR';
    return graph.nodes.map((n) => ({
      id: n.id,
      type: n.kind === 'folder' ? 'folderNode' : 'jobNode',
      position: n.position,
      targetPosition: horizontal ? Position.Left : Position.Top,
      sourcePosition: horizontal ? Position.Right : Position.Bottom,
      connectable: false,
      deletable: false,
      data: { job: n.job, synthetic: n.synthetic },
    }));
  }, [graph, direction]);

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);

  // New data for the same workflow (a status changed) keeps where the user dragged things; a different workflow starts fresh
  const lastKey = useRef(structureKey);
  useEffect(() => {
    const same = lastKey.current === structureKey;
    lastKey.current = structureKey;
    setNodes((prev) => {
      if (!same) return initialNodes;
      // keep the dragged position AND the measured size: a node handed back without its size stays hidden until it is measured
      // again, and an unchanged node is never re-measured, so after a status update the graph could stay blank
      const old = new Map(prev.map((n) => [n.id, n]));
      return initialNodes.map((n) => {
        const o = old.get(n.id);
        if (!o) return n;
        const kept = { ...n, position: o.position };
        if (o.measured) kept.measured = o.measured;
        if (o.width != null) kept.width = o.width;
        if (o.height != null) kept.height = o.height;
        return kept;
      });
    });
  }, [initialNodes, structureKey, setNodes]);

  // a different workflow, folder or direction: bring the whole thing into view once nodes are measured
  useEffect(() => {
    pendingFitKeyRef.current = structureKey;
  }, [structureKey]);

  // fitView resolves false when no node has a size yet (new nodes are not measured): keep the request and retry, instead of
  // dropping it and leaving the view on an empty spot after the run changed the graph
  useEffect(() => {
    if (!nodesInitialized || pendingFitKeyRef.current !== structureKey) return undefined;
    let cancelled = false;
    let timer = 0;
    let tries = 0;
    const attempt = () => {
      if (cancelled || pendingFitKeyRef.current !== structureKey) return;
      Promise.resolve(fitView({ padding: FIT_PADDING, maxZoom: 1.05, duration: 200 })).then((ok) => {
        if (cancelled) return;
        if (ok !== false || tries >= 15) {
          pendingFitKeyRef.current = '';
        } else {
          tries += 1;
          timer = setTimeout(attempt, 120);
        }
      });
    };
    const raf = requestAnimationFrame(attempt);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [nodesInitialized, structureKey, nodes, fitView]);

  // "Reset layout": back to the computed positions
  const firstReset = useRef(resetKey);
  useEffect(() => {
    if (firstReset.current === resetKey) return;
    firstReset.current = resetKey;
    setNodes(initialNodes);
    const t = setTimeout(() => fitView({ padding: FIT_PADDING, maxZoom: 1.05, duration: 200 }), 60);
    return () => clearTimeout(t);
  }, [resetKey, initialNodes, setNodes, fitView]);

  // selection, search / status fading and the play button are layered on without moving anything
  const viewNodes = useMemo(
    () =>
      nodes.map((n) => {
        const name = n.data.job?.name;
        const isJob = n.type === 'jobNode';
        return {
          ...n,
          selected: n.id === selectedId,
          data: {
            ...n.data,
            dim: Boolean(dimmed && name && dimmed.has(name)),
            onPlay: isJob && onPlayJob ? () => onPlayJob(name) : null,
            playBusy: isJob && playBusyId === name,
            playTitle: playBlockedReason || '',
          },
        };
      }),
    [nodes, selectedId, dimmed, onPlayJob, playBusyId, playBlockedReason],
  );

  // Flow tab (jobs carry a run status): only edges from running/finished jobs show live status colors; unrun/preview edges stay grey
  const edges = useMemo(() => {
    const status = new Map(graph.nodes.map((n) => [n.id, String(n.job?.status || '').toLowerCase()]));
    const hasStatus = graph.nodes.some((n) => n.job?.status);
    const isRunning = (id) => ['running', 'active'].includes(status.get(id));
    const isExecuted = (id) =>
      ['running', 'active', 'done', 'success', 'succeeded', 'ok', 'finished', 'failed', 'error', 'notok', 'killed'].includes(
        status.get(id),
      );
    return graph.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      type: 'stream',
      data: {
        ...e,
        idle: hasStatus && !isRunning(e.source) && !isRunning(e.target),
        muted: !hasStatus || !isExecuted(e.source),
      },
      selectable: false,
      focusable: false,
      deletable: false,
      reconnectable: false,
    }));
  }, [graph]);

  // Follow: keep the view on one job
  useEffect(() => {
    if (!followId) return;
    const target = graph.nodes.find((n) => n.job?.name === followId);
    if (!target) return;
    setCenter(target.position.x + target.size.w / 2, target.position.y + target.size.h / 2, {
      zoom: Math.max(getZoom(), 0.8),
      duration: 400,
    });
  }, [followId, graph, setCenter, getZoom]);

  const handleNodeClick = useCallback((_e, node) => onSelect?.(node.id, node), [onSelect]);

  return (
    <ReactFlow
      nodes={viewNodes}
      edges={edges}
      onNodesChange={onNodesChange}
      onNodeClick={handleNodeClick}
      onPaneClick={() => onSelect?.(null, null)}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      nodesDraggable={!locked}
      nodesConnectable={false}
      edgesFocusable={false}
      edgesReconnectable={false}
      connectOnClick={false}
      deleteKeyCode={null}
      onlyRenderVisibleElements={false}
      fitView
      fitViewOptions={{ padding: FIT_PADDING, maxZoom: 1.05 }}
      onInit={() => {
        requestAnimationFrame(() => fitView({ padding: FIT_PADDING, maxZoom: 1.05 }));
      }}
      minZoom={0.05}
      maxZoom={2.5}
      proOptions={{ hideAttribution: true }}
    >
      <Controls className="jsv-controls" showInteractive={false}>
        <ControlButton
          onClick={() => setLocked((v) => !v)}
          title={locked ? 'Unlock: allow dragging jobs' : 'Lock: stop dragging jobs'}
          aria-label={locked ? 'Unlock layout' : 'Lock layout'}
          aria-pressed={locked}
          className={locked ? 'is-locked' : ''}
        >
          {locked ? <Lock size={14} /> : <Unlock size={14} />}
        </ControlButton>
        {onFullscreen ? (
          <ControlButton
            onClick={onFullscreen}
            title="Full screen: open the flow in a large window"
            aria-label="Open the flow in full screen"
          >
            <Maximize2 size={14} />
          </ControlButton>
        ) : null}
      </Controls>
      {stats && stats.length > 0 ? (
        <div className="jsv-flow-stats-list" aria-label="Workflow summary">
          {stats
            .filter(([label, value]) => {
              const hideIfZero =
                label === 'Timed jobs' ||
                label === 'External conditions' ||
                label === 'Warnings' ||
                label === 'Errors';
              return !hideIfZero || Number(value) > 0;
            })
            .map(([label, value, tone]) => (
            <div
              key={label}
              className="jsv-flow-stat-item"
              data-tone={tone && value > 0 ? tone : undefined}
              data-label={label.toLowerCase()}
            >
              <span className="jsv-flow-stat-label">{label}</span>
              <strong className="jsv-flow-stat-val">{value ?? 0}</strong>
            </div>
          ))}
        </div>
      ) : null}
    </ReactFlow>
  );
}

/**
 * The flow canvas shared by the review dialog and the Flow tab: folders and jobs left to right (or top to bottom),
 * animated dependencies (or still ones for a preview), minimap, zoom and a lock that stops dragging. Links come from the workflow.
 */
export function StreamFlow({ animated = true, ...props }) {
  return (
    <div className={`jsv-theme jsv-flow${animated ? '' : ' is-static'}`}>
      <ReactFlowProvider>
        <Canvas {...props} />
      </ReactFlowProvider>
      <div className="jsv-legend" aria-label="Legend">
        <span>
          <i className="jsv-key jsv-key-neutral" /> Runs after (sequential / parallel)
        </span>
        <span>
          <i className="jsv-key jsv-key-success" /> On OK
        </span>
        <span>
          <i className="jsv-key jsv-key-danger" /> On NOTOK
        </span>
        <span>
          <i className="jsv-key jsv-key-dotted" /> Folder contains
        </span>
      </div>
    </div>
  );
}

export default StreamFlow;
