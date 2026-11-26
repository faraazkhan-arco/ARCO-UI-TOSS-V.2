import test from 'node:test';
import assert from 'node:assert/strict';
import { parseControlMJobs, buildJobStream, listFolders } from '../jobStream/controlmStream.js';

// the DOM parser only exists in the browser; xmldom stands in for it here
let DomParser = null;
try {
  ({ DOMParser: DomParser } = await import('@xmldom/xmldom'));
} catch {
  DomParser = null;
}
const parse = (xml) => parseControlMJobs(xml, DomParser, undefined);
const skip = DomParser ? false : 'no DOM parser available';

const job = (name, inc = [], out = [], extra = {}) => ({
  id: `job__${name}`,
  name,
  tasktype: 'Command',
  isFolder: false,
  application: 'APP',
  subApplication: '',
  folderPath: ['F'],
  folder: 'F',
  nodeid: 'N1',
  priority: '1',
  critical: false,
  cyclic: false,
  runAs: 'svc',
  cmd: 'run',
  description: '',
  inConditions: inc.map((n) => ({ name: n, sign: 'ADD' })),
  outConditions: out.map((n) => ({ name: n, sign: 'ADD', code: 'OK' })),
  rawXml: '',
  ...extra,
});

test('a fork and join: parallel jobs share a stage and the join waits for both', () => {
  const g = buildJobStream({
    jobs: [
      job('A', [], ['a']),
      job('B', ['a'], ['b']),
      job('C', ['a'], ['c']),
      job('D', ['b', 'c'], []),
    ],
  });
  const rank = (n) => g.nodes.find((x) => x.job?.name === n).rank;
  assert.equal(rank('B'), rank('C'));
  assert.ok(rank('A') < rank('B') && rank('B') < rank('D'));
  assert.equal(g.stats.widestParallel >= 2, true);
  assert.equal(g.edges.filter((e) => e.kind === 'condition').length, 4);
  assert.equal(g.stats.conditionLinks, 4);
});

test('a plain chain is sequential: one job per stage', () => {
  const g = buildJobStream({ jobs: [job('A', [], ['a']), job('B', ['a'], ['b']), job('C', ['b'], [])] });
  assert.equal(g.stats.stages >= 3, true);
  assert.equal(g.stats.widestParallel >= 1, true);
  const ranks = g.nodes.filter((n) => n.job).map((n) => n.rank);
  assert.equal(new Set(ranks).size, 3);
});

test('wrapper folders become folder nodes that contain the entry jobs', () => {
  const g = buildJobStream({
    jobs: [
      job('A', [], ['a'], { folderPath: ['ROOT', 'EOD'], folder: 'ROOT.EOD' }),
      job('B', ['a'], [], { folderPath: ['ROOT', 'EOD'], folder: 'ROOT.EOD' }),
    ],
  });
  const folders = g.nodes.filter((n) => n.kind === 'folder');
  assert.equal(folders.length, 2); // ROOT and ROOT.EOD
  const contains = g.edges.filter((e) => e.kind === 'contains');
  // ROOT -> EOD, EOD -> A (B is started by A, so only A is an entry job)
  assert.equal(contains.length, 2);
  assert.ok(!contains.some((e) => e.target === 'job__B'));
});

test('deleting conditions never create a dependency; unknown in-conditions are reported', () => {
  const g = buildJobStream({
    jobs: [
      job('A', [], [], { outConditions: [{ name: 'x', sign: 'DEL', code: 'OK' }] }),
      job('B', ['x', 'MANUAL'], []),
    ],
  });
  assert.equal(g.edges.filter((e) => e.kind === 'condition').length, 0);
  assert.equal(g.stats.unresolvedConditions, 2);
});

test('NOTOK conditions are flagged on the edge', () => {
  const g = buildJobStream({
    jobs: [
      job('A', [], [], { outConditions: [{ name: 'bad', sign: 'ADD', code: 'NOTOK' }] }),
      job('B', ['bad'], []),
    ],
  });
  assert.equal(g.edges[0].isNotOk, true);
});

test('top-to-bottom layout ranks by y instead of x', () => {
  const g = buildJobStream({ jobs: [job('A', [], ['a']), job('B', ['a'], [])] }, { direction: 'TB' });
  const [a, b] = ['A', 'B'].map((n) => g.nodes.find((x) => x.job?.name === n));
  assert.ok(a.position.y < b.position.y);
});

test('parses a SMART-table export (conditions via IN and ON/DOCOND)', { skip }, () => {
  const xml = `<DEFTABLE><TABLE DATACENTER="EM1" TABLE_NAME="FIN"><JOB JOBNAME="ROOT" TASKTYPE="SMART Table" APPLICATION_GROUP="ROOT"><ON CODE="OK" STMT="*"><DOCOND NAME="ROOT_DONE" SIGN="ADD"/></ON></JOB><JOB JOBNAME="LOAD" TASKTYPE="Command" CMDLINE="load.sh" APPLICATION_GROUP="ROOT.INGEST"><IN NAME="ROOT_DONE" SIGN="ADD"/></JOB></TABLE></DEFTABLE>`;
  const data = parse(xml);
  assert.equal(data.tableName, 'FIN');
  assert.equal(data.jobs.length, 2);
  assert.equal(data.jobs[0].isFolder, true);
  assert.deepEqual(data.jobs[1].folderPath, ['ROOT', 'INGEST']);
  const g = buildJobStream(data);
  assert.equal(g.stats.conditionLinks, 1);
  assert.equal(g.stats.folders, 1);
  assert.equal(g.stats.totalJobs, 1);
});

test('parses a wrapper-folder export and an INCOND/OUTCOND pair', { skip }, () => {
  const xml = `<folder><parent1><child1><JOB JOBNAME="J1" APPLICATION="Murex"><OUTCOND NAME="J1-OK" SIGN="+"/></JOB><JOB JOBNAME="J2" APPLICATION="Murex"><INCOND NAME="J1-OK" AND_OR="A"/></JOB></child1></parent1></folder>`;
  const data = parse(xml);
  assert.deepEqual(data.jobs[0].folderPath, ['folder', 'parent1', 'child1']);
  const g = buildJobStream(data);
  assert.equal(g.stats.conditionLinks, 1);
  assert.equal(g.stats.folders, 3);
});

test('rejects files that are not XML or have no jobs', { skip }, () => {
  assert.throws(() => parse('<a><b></a>'), /not valid XML|No JOB/);
  assert.throws(() => parse('<DEFTABLE></DEFTABLE>'), /No JOB elements/);
});

test('handles a few hundred jobs', () => {
  const jobs = [];
  for (let i = 0; i < 320; i += 1) jobs.push(job(`J${i}`, i ? [`c${Math.floor((i - 1) / 3)}`] : [], [`c${i}`]));
  const t = Date.now();
  const g = buildJobStream({ jobs });
  assert.equal(g.stats.totalJobs, 320);
  assert.ok(Date.now() - t < 5000);
});

test('explicit links draw dependencies without conditions (used by the Flow tab)', () => {
  const g = buildJobStream({
    jobs: [job('A'), job('B'), job('C')],
    links: [
      { source: 'job__A', target: 'job__B' },
      { source: 'job__A', target: 'job__C' },
      { source: 'job__A', target: 'job__A' },
      { source: 'job__A', target: 'job__MISSING' },
    ],
  });
  assert.equal(g.edges.filter((e) => e.kind === 'condition').length, 2);
  const rank = (n) => g.nodes.find((x) => x.job?.name === n).rank;
  assert.equal(rank('B'), rank('C'));
  assert.ok(rank('A') < rank('B'));
});

test('listFolders counts the jobs under each folder, including the ones above it', () => {
  const data = {
    jobs: [
      job('A', [], ['a'], { folderPath: ['ROOT', 'EOD'], folder: 'ROOT.EOD' }),
      job('B', ['a'], [], { folderPath: ['ROOT', 'EOD'], folder: 'ROOT.EOD' }),
      job('C', [], [], { folderPath: ['ROOT', 'RISK'], folder: 'ROOT.RISK' }),
    ],
  };
  const folders = listFolders(data);
  assert.deepEqual(
    folders.map((f) => [f.path, f.count]),
    [['ROOT', 3], ['ROOT.EOD', 2], ['ROOT.RISK', 1]],
  );
});

test('choosing a folder shows only that folder, keeps its links and does not call outside conditions unresolved', () => {
  const data = {
    jobs: [
      job('A', [], ['a'], { folderPath: ['ROOT', 'EOD'], folder: 'ROOT.EOD' }),
      job('B', ['a'], ['b'], { folderPath: ['ROOT', 'EOD'], folder: 'ROOT.EOD' }),
      job('C', ['b'], [], { folderPath: ['ROOT', 'RISK'], folder: 'ROOT.RISK' }),
    ],
  };
  const g = buildJobStream(data, { folder: 'ROOT.EOD' });
  assert.deepEqual(g.nodes.filter((n) => n.job).map((n) => n.job.name).sort(), ['A', 'B']);
  assert.equal(g.stats.conditionLinks, 1); // A -> B only; B -> C leaves the folder
  assert.equal(g.stats.unresolvedConditions, 0);
  // the chosen folder is the top of the view: ROOT is not drawn
  const folders = g.nodes.filter((n) => n.kind === 'folder').map((n) => n.synthetic.fullPath);
  assert.deepEqual(folders, ['ROOT.EOD']);
  // and the parent folder shows everything below it
  const all = buildJobStream(data, { folder: 'ROOT' });
  assert.equal(all.stats.totalJobs, 3);
});
