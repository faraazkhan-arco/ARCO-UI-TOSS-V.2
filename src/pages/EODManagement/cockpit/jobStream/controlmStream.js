/**
 * Control-M XML -> job stream graph for the upload preview.
 *
 * Handles the two shapes Control-M exports come in:
 *  - jobs inside wrapper elements (<folder><parent><child><JOB/>, <SMART_FOLDER><JOB/>): the folder path
 *    is the chain of enclosing elements, and folders are drawn as their own nodes;
 *  - SMART table jobs (TASKTYPE="SMART Table") grouped by APPLICATION_GROUP="ROOT.A.B".
 *
 * Dependencies come from conditions: job B runs after job A when B has an IN/INCOND whose NAME matches an
 * OUTCOND (SIGN "+") or an ON/DOCOND (SIGN "ADD") of A. Deleting conditions never create a dependency.
 *
 * No React in here. Parsing needs a DOM parser (passed in so tests can run in node); the graph step is plain data.
 */
import { layout as dagreLayout, graphlib } from '@dagrejs/dagre';

export const SIZES = {
  job: { w: 270, h: 140 },
  folder: { w: 300, h: 120 },
};

const attr = (el, name) => el.getAttribute(name) || '';
const elementChildren = (el) => Array.from(el.childNodes).filter((n) => n.nodeType === 1);
const ADD_SIGNS = new Set(['ADD', '+', '']);

function folderLabel(el) {
  return attr(el, 'FOLDER_NAME') || attr(el, 'TABLE_NAME') || attr(el, 'JOBNAME') || el.tagName;
}

/** The chain of wrapper elements above a JOB, outermost first (the DEFTABLE root is not a folder). */
function ancestorPath(el) {
  const path = [];
  let p = el.parentNode;
  while (p && p.nodeType === 1) {
    if (p.tagName !== 'DEFTABLE') path.unshift(folderLabel(p));
    p = p.parentNode;
  }
  return path;
}

/** Read every JOB of a Control-M export into plain objects. Throws a readable Error when the file is unusable. */
export function parseControlMJobs(xmlText, DomParser = globalThis.DOMParser, Serializer = globalThis.XMLSerializer) {
  if (!DomParser) throw new Error('XML parsing is not available in this environment.');
  const raw = String(xmlText ?? '');
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(raw)) {
    throw new Error('Unsafe XML construct detected (DOCTYPE/ENTITY declarations are not allowed).');
  }
  const doc = new DomParser().parseFromString(raw, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length) {
    throw new Error('This file is not valid XML. Check that it is a Control-M definitions export.');
  }
  const els = Array.from(doc.getElementsByTagName('JOB'));
  if (!els.length) throw new Error('No JOB elements found. Expected a Control-M job-definitions export.');

  const table = doc.getElementsByTagName('TABLE')[0];
  const serializer = Serializer ? new Serializer() : null;

  const jobs = els.map((el, index) => {
    const name = attr(el, 'JOBNAME') || `JOB_${index + 1}`;
    const tasktype = attr(el, 'TASKTYPE') || 'Command';
    const isFolder = /smart|table/i.test(tasktype);
    const group = attr(el, 'APPLICATION_GROUP');
    const folderPath = group ? group.split('.').filter(Boolean) : ancestorPath(el);

    const inConditions = [];
    const outConditions = [];
    elementChildren(el).forEach((child) => {
      if (child.tagName === 'IN' || child.tagName === 'INCOND') {
        const cond = attr(child, 'NAME');
        if (cond) inConditions.push({ name: cond, sign: attr(child, 'SIGN') || 'ADD', andOr: attr(child, 'AND_OR') || 'A' });
      } else if (child.tagName === 'OUTCOND') {
        const cond = attr(child, 'NAME');
        if (cond) outConditions.push({ name: cond, sign: attr(child, 'SIGN') || '+', code: 'OK' });
      } else if (child.tagName === 'ON') {
        const code = attr(child, 'CODE') || '*';
        elementChildren(child)
          .filter((c) => c.tagName === 'DOCOND')
          .forEach((d) => {
            const cond = attr(d, 'NAME');
            if (cond) outConditions.push({ name: cond, sign: attr(d, 'SIGN') || 'ADD', code });
          });
      }
    });

    return {
      id: `job__${index}`,
      name,
      tasktype,
      isFolder,
      application: attr(el, 'APPLICATION'),
      subApplication: attr(el, 'SUB_APPLICATION'),
      folderPath,
      folder: folderPath.join('.'),
      nodeid: attr(el, 'NODEID'),
      priority: attr(el, 'PRIORITY'),
      critical: attr(el, 'CRITICAL') === '1',
      cyclic: attr(el, 'CYCLIC') === '1',
      runAs: attr(el, 'RUN_AS'),
      cmd: attr(el, 'CMDLINE') || attr(el, 'FILE_NAME'),
      description: attr(el, 'DESCRIPTION'),
      fromTime: attr(el, 'FROM_TIME') || attr(el, 'TIMEFROM'),
      toTime: attr(el, 'TO_TIME') || attr(el, 'TIMETO'),
      inConditions,
      outConditions,
      rawXml: serializer ? serializer.serializeToString(el) : '',
    };
  });

  return {
    tableName: table ? attr(table, 'TABLE_NAME') || 'CONTROL_M_TABLE' : '',
    dataCenter: table ? attr(table, 'DATACENTER') : '',
    jobs,
  };
}

const producesCondition = (c) => ADD_SIGNS.has(String(c.sign).toUpperCase()) || String(c.sign) === '+';

/**
 * Nodes, edges, layout and counts for the preview.
 * @param {{tableName?:string,dataCenter?:string,jobs:Array,links?:Array<{source:string,target:string,conditionName?:string}>}} data  result of parseControlMJobs (or hand-built)
 * @param {{direction?:'LR'|'TB'}} [options]
 */
export function buildJobStream(data, { direction = 'LR', folder = null } = {}) {
  const allJobs = data.jobs;
  // a chosen folder shows that folder and everything under it; links to jobs elsewhere are not drawn
  const jobs = folder ? allJobs.filter((j) => j.folder === folder || j.folder.startsWith(`${folder}.`)) : allJobs;
  const jobIdSet = new Set(jobs.map((j) => j.id));
  const keepFrom = folder ? folder.split('.').length : 1;
  const hasSmartFolders = allJobs.some((j) => j.isFolder);

  // folder nodes: SMART tables are folders already; otherwise one per distinct wrapper path
  const folderNodes = [];
  const folderIdByPath = new Map();
  if (!hasSmartFolders) {
    jobs.forEach((j) => {
      j.folderPath.forEach((part, i) => {
        if (i + 1 < keepFrom) return;
        const full = j.folderPath.slice(0, i + 1).join('.');
        if (folderIdByPath.has(full)) return;
        const id = `folder__${full}`;
        folderIdByPath.set(full, id);
        folderNodes.push({
          id,
          name: part,
          fullPath: full,
          level: i + 1,
          parentId: i + 1 > keepFrom ? folderIdByPath.get(j.folderPath.slice(0, i).join('.')) : null,
          isSynthetic: true,
        });
      });
    });
  }

  // who sets each condition
  const producers = new Map();
  allJobs.forEach((j) =>
    j.outConditions.forEach((c) => {
      if (!producesCondition(c)) return;
      if (!producers.has(c.name)) producers.set(c.name, []);
      producers.get(c.name).push({ job: j, code: c.code });
    }),
  );

  const edges = [];
  const seen = new Set();
  const hasPredecessor = new Set();
  const unresolved = [];
  jobs.forEach((consumer) =>
    consumer.inConditions.forEach((inc) => {
      const list = producers.get(inc.name);
      if (!list) {
        unresolved.push({ job: consumer.name, condition: inc.name });
        return;
      }
      list.forEach(({ job: producer, code }) => {
        if (producer === consumer || !jobIdSet.has(producer.id)) return;
        const id = `edge__${producer.id}__${consumer.id}__${inc.name}`;
        if (seen.has(id)) return;
        seen.add(id);
        hasPredecessor.add(consumer.id);
        edges.push({
          id,
          source: producer.id,
          target: consumer.id,
          kind: 'condition',
          conditionName: inc.name,
          isNotOk: code === 'NOTOK',
          isOk: code === 'OK',
        });
      });
    }),
  );

  // explicit links (a workflow that already knows its predecessors, e.g. the Flow tab): same kind of edge, no condition name
  const jobIds = new Set(jobs.map((j) => j.id));
  (data.links || []).forEach((l) => {
    const id = `link__${l.source}__${l.target}`;
    if (seen.has(id) || l.source === l.target || !jobIds.has(l.source) || !jobIds.has(l.target)) return;
    seen.add(id);
    hasPredecessor.add(l.target);
    edges.push({ id, source: l.source, target: l.target, kind: 'condition', conditionName: l.conditionName || '', isNotOk: false, isOk: false });
  });

  // hierarchy: a folder holds its sub-folders and the jobs that nothing else starts
  folderNodes.forEach((f) => {
    if (f.parentId) {
      edges.push({ id: `contains__${f.parentId}__${f.id}`, source: f.parentId, target: f.id, kind: 'contains' });
    }
  });
  if (!hasSmartFolders) {
    jobs.forEach((j) => {
      const parent = folderIdByPath.get(j.folder);
      if (parent && !hasPredecessor.has(j.id)) {
        edges.push({ id: `contains__${parent}__${j.id}`, source: parent, target: j.id, kind: 'contains' });
      }
    });
  }

  // layout
  const g = new graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: direction, nodesep: 40, ranksep: 80, marginx: 40, marginy: 40 });

  const nodes = [];
  jobs.forEach((j) => {
    const size = j.isFolder ? SIZES.folder : SIZES.job;
    g.setNode(j.id, { width: size.w, height: size.h });
    nodes.push({ id: j.id, kind: j.isFolder ? 'folder' : 'job', size, job: j });
  });
  folderNodes.forEach((f) => {
    g.setNode(f.id, { width: SIZES.folder.w, height: SIZES.folder.h });
    nodes.push({ id: f.id, kind: 'folder', size: SIZES.folder, synthetic: f });
  });
  edges.forEach((e) => g.setEdge(e.source, e.target));
  dagreLayout(g);

  const horizontal = direction === 'LR';
  nodes.forEach((n) => {
    const p = g.node(n.id);
    n.position = { x: p.x - n.size.w / 2, y: p.y - n.size.h / 2 };
    n.rank = Math.round(horizontal ? p.x : p.y);
  });

  // sequential vs parallel: nodes that share a rank run side by side
  const perRank = new Map();
  nodes.forEach((n) => perRank.set(n.rank, (perRank.get(n.rank) || 0) + 1));
  const widest = Math.max(0, ...perRank.values());

  const commandJobs = jobs.filter((j) => !j.isFolder);
  const agentNodes = [...new Set(jobs.map((j) => j.nodeid).filter(Boolean))].sort();
  const stats = {
    totalJobs: commandJobs.length,
    folders: jobs.filter((j) => j.isFolder).length + folderNodes.length,
    cyclicJobs: jobs.filter((j) => j.cyclic).length,
    criticalJobs: jobs.filter((j) => j.critical).length,
    conditionLinks: edges.filter((e) => e.kind === 'condition').length,
    stages: perRank.size,
    widestParallel: widest,
    maxDepth: Math.max(1, ...jobs.map((j) => j.folderPath.length), ...folderNodes.map((f) => f.level)),
    agentNodes,
    unresolvedConditions: unresolved.length,
  };

  return { nodes, edges, stats, unresolved, tableName: data.tableName || '', dataCenter: data.dataCenter || '' };
}

/** Parse and build in one step. */
export function buildJobStreamFromXml(xmlText, options, DomParser, Serializer) {
  return buildJobStream(parseControlMJobs(xmlText, DomParser, Serializer), options);
}

/** Every folder path in the file (and the ones above it), with how many jobs sit under each. */
export function listFolders(data) {
  const map = new Map();
  data.jobs.forEach((j) => {
    j.folderPath.forEach((part, i) => {
      const path = j.folderPath.slice(0, i + 1).join('.');
      if (!map.has(path)) map.set(path, { path, name: part, level: i + 1, count: 0 });
    });
  });
  data.jobs.forEach((j) => {
    if (j.isFolder) return;
    j.folderPath.forEach((_, i) => {
      map.get(j.folderPath.slice(0, i + 1).join('.')).count += 1;
    });
  });
  return [...map.values()].sort((a, b) => a.path.localeCompare(b.path));
}
