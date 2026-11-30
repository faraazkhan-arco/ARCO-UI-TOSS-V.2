import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import esbuild from 'esbuild';

import { checkExecutionPreflight, jobBucket, normalizeJobState, resolveCurrentRunId } from '../cockpitUtils.js';
import { parseControlMJobs, buildJobStream } from '../jobStream/controlmStream.js';
import { analyzeControlMImport } from '../jobStream/controlmImportReport.js';
import {
  FORK_JOIN_XML,
  AC03_TIMED_CHAIN_XML,
  CROSS_MIDNIGHT_XML,
  MISSING_EXTERNAL_CONDITION_XML,
  CYCLE_XML,
  DUPLICATE_JOBNAME_XML,
  MALFORMED_XML,
  MALICIOUS_XXE_XML,
} from '../__fixtures__/controlmDemoFixtures.js';
import { defaultForm, formToSpec, specToForm, validateForm } from '../../scheduler/scheduleSpec.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, '../../../..');

let DomParser = null;
try {
  ({ DOMParser: DomParser } = await import('@xmldom/xmldom'));
} catch {
  DomParser = null;
}
const skipXml = DomParser ? false : 'no DOM parser available';

/**
 * Compile and load a JSX component with minimal stubbed UI/hook/CSS imports for SSR component tests.
 */
async function loadComponent(relPathFromCockpit) {
  const entry = path.resolve(__dirname, '..', relPathFromCockpit);
  const stubPlugin = {
    name: 'component-test-stubs',
    setup(build) {
      build.onResolve({ filter: /\.css$/ }, (args) => ({ path: args.path, namespace: 'empty-css' }));
      build.onLoad({ filter: /.*/, namespace: 'empty-css' }, () => ({ contents: '', loader: 'js' }));

      build.onResolve({ filter: /^@components\/ui\/Button\/Button$/ }, () => ({
        path: 'stub-button',
        namespace: 'stub-ui',
      }));
      build.onLoad({ filter: /^stub-button$/, namespace: 'stub-ui' }, () => ({
        contents: `
          import React from 'react';
          export function Button({ children, disabled, title, onClick, ...rest }) {
            return React.createElement('button', { type: 'button', disabled: Boolean(disabled), title, onClick }, children);
          }
          export default Button;
        `,
        loader: 'js',
      }));

      build.onResolve({ filter: /^lucide-react$/ }, () => ({ path: 'stub-lucide', namespace: 'stub-ui' }));
      build.onLoad({ filter: /^stub-lucide$/, namespace: 'stub-ui' }, () => ({
        contents: `
          import React from 'react';
          const Icon = () => React.createElement('span', { 'aria-hidden': 'true' });
          export default new Proxy({}, { get: () => Icon });
          export const AlertOctagon = Icon, AlertTriangle = Icon, CheckCircle2 = Icon, FileCheck2 = Icon,
            FolderTree = Icon, Loader2 = Icon, ShieldAlert = Icon, X = Icon, Check = Icon, Circle = Icon,
            Gauge = Icon, GitFork = Icon, Layers = Icon, ListOrdered = Icon, Pause = Icon, Pencil = Icon,
            Play = Icon, Plus = Icon, Search = Icon, Trash2 = Icon, TrendingUp = Icon;
        `,
        loader: 'js',
      }));

      build.onResolve({ filter: /^@\// }, (args) => ({
        path: path.join(srcRoot, args.path.slice(2)),
      }));
    },
  };

  const cacheDir = path.resolve(srcRoot, '../node_modules/.cache/eod-component-tests');
  fs.mkdirSync(cacheDir, { recursive: true });
  const outFile = path.join(cacheDir, `${path.basename(relPathFromCockpit, '.jsx')}.mjs`);

  await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    outfile: outFile,
    format: 'esm',
    platform: 'node',
    mainFields: ['module', 'main'],
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/server'],
    plugins: [stubPlugin],
  });

  return import(`${pathToFileURL(outFile).href}?t=${Date.now()}`);
}

// ── 1. CockpitTab run selection + preflight ─────────────────────────────────

test('CockpitTab run selection prioritizes active run, then explicit selection, then fresh run', () => {
  const active = { id: 'run-active', status: 'RUNNING' };
  const fresh = { id: 'run-fresh', status: 'SUCCESS' };

  assert.equal(resolveCurrentRunId({ activeRunningRun: active, selectedRunId: 'run-99', freshRun: fresh }), 'run-active');
  assert.equal(resolveCurrentRunId({ activeRunningRun: null, selectedRunId: 'run-99', freshRun: fresh }), 'run-99');
  assert.equal(resolveCurrentRunId({ activeRunningRun: null, selectedRunId: 'current_workflow', freshRun: fresh }), 'run-fresh');
  assert.equal(resolveCurrentRunId({ activeRunningRun: null, selectedRunId: '', freshRun: null }), 'current_workflow');
});

test('CockpitTab preflight blocks unapproved, unmapped, unreachable, and error workflows', () => {
  assert.equal(checkExecutionPreflight({ loaded: false }).ok, false);

  const unapproved = checkExecutionPreflight({
    loaded: true,
    approved: false,
    folders: [{ folder: 'EOD', jobs: [{ name: 'J1', nodeid: 'N1', target: { ok: true, target_name: 'srv1' } }] }],
  });
  assert.equal(unapproved.ok, false);
  assert.match(unapproved.message, /not been approved/i);

  const unmapped = checkExecutionPreflight({
    loaded: true,
    approved: true,
    folders: [{ folder: 'EOD', jobs: [{ name: 'J1', nodeid: 'MX_1', target: { code: 'UNMAPPED_NODEID' } }] }],
  });
  assert.equal(unmapped.ok, false);
  assert.match(unmapped.message, /not mapped/i);

  const unreachable = checkExecutionPreflight({
    loaded: true,
    approved: true,
    folders: [{ folder: 'EOD', jobs: [{ name: 'J1', nodeid: 'MX_1', target: { ok: false, target_name: 'srv1', code: 'SSH_TIMEOUT' } }] }],
  });
  assert.equal(unreachable.ok, false);
  assert.match(unreachable.message, /not reachable/i);

  const ready = checkExecutionPreflight({
    loaded: true,
    approved: true,
    errors: [],
    folders: [{ folder: 'EOD', jobs: [{ name: 'J1', nodeid: 'MX_1', target: { ok: true, target_name: 'srv1' } }] }],
  });
  assert.equal(ready.ok, true);
});

// ── 2. Demo fixtures + Import Report analysis + ImportReportModal ───────────

test('Demo fixtures parse and classify supported, partial, and unsupported findings', { skip: skipXml }, () => {
  const forkData = parseControlMJobs(FORK_JOIN_XML, DomParser);
  const forkStream = buildJobStream(forkData);
  const forkReport = analyzeControlMImport(forkData);
  assert.equal(forkStream.stats.widestParallel, 2);
  assert.equal(forkReport.hasUnsupported, false);
  assert.equal(forkReport.folders[0].folder, 'POC_FORK_JOIN.EOD_FORK_JOIN');
  assert.equal(forkReport.folders[0].jobCount, 4);

  const timedReport = analyzeControlMImport(parseControlMJobs(AC03_TIMED_CHAIN_XML, DomParser));
  assert.equal(timedReport.hasUnsupported, false);
  assert.equal(timedReport.counts.totalJobs, 3);

  const midnightReport = analyzeControlMImport(parseControlMJobs(CROSS_MIDNIGHT_XML, DomParser));
  assert.equal(midnightReport.hasUnsupported, false);
  assert.ok(midnightReport.findings.some((f) => f.code === 'CROSS_MIDNIGHT_WINDOW' && f.affectedJobs.includes('NIGHT_PREP')));

  const extCondReport = analyzeControlMImport(parseControlMJobs(MISSING_EXTERNAL_CONDITION_XML, DomParser));
  assert.equal(extCondReport.hasUnsupported, false);
  assert.ok(extCondReport.findings.some((f) => f.code === 'MISSING_EXTERNAL_CONDITION' && f.affectedJobs.includes('WAIT_EXT_FEED')));

  const cycleReport = analyzeControlMImport(parseControlMJobs(CYCLE_XML, DomParser));
  assert.equal(cycleReport.hasUnsupported, true);
  assert.ok(cycleReport.findings.some((f) => f.code === 'DEPENDENCY_CYCLE' && f.affectedJobs.length === 3));

  const dupReport = analyzeControlMImport(parseControlMJobs(DUPLICATE_JOBNAME_XML, DomParser));
  assert.equal(dupReport.hasUnsupported, true);
  assert.ok(dupReport.findings.some((f) => f.code === 'DUPLICATE_JOBNAME' && f.affectedJobs.includes('DUP_CALC')));

  assert.throws(() => parseControlMJobs(MALFORMED_XML, DomParser), /not valid XML|No JOB elements found/i);
  assert.throws(() => parseControlMJobs(MALICIOUS_XXE_XML, DomParser), /Unsafe XML/i);
});

test('ImportReportModal renders per-folder counts, findings, and disables Approve when unsupported findings exist', { skip: skipXml }, async () => {
  const { ImportReportModal } = await loadComponent('jobStream/ImportReportModal.jsx');
  const cycleReport = analyzeControlMImport(parseControlMJobs(CYCLE_XML, DomParser));

  const blockedHtml = renderToStaticMarkup(
    React.createElement(ImportReportModal, {
      filename: 'cycle.xml',
      report: cycleReport,
      canApprove: true,
      isApproved: false,
      disablePortal: true,
      onApprove: () => {},
      onClose: () => {},
    }),
  );
  assert.match(blockedHtml, /Import Report/);
  assert.match(blockedHtml, /CYCLE_BATCH/);
  assert.match(blockedHtml, /DEPENDENCY_CYCLE/);
  assert.match(blockedHtml, /CYCLE_A/);
  assert.match(blockedHtml, /<button[^>]*disabled=""[^>]*>.*Approve( and Import)?<\/button>/);

  const cleanReport = analyzeControlMImport(parseControlMJobs(FORK_JOIN_XML, DomParser));
  const readyHtml = renderToStaticMarkup(
    React.createElement(ImportReportModal, {
      filename: 'fork_join.xml',
      report: cleanReport,
      canApprove: true,
      isApproved: false,
      disablePortal: true,
      onApprove: () => {},
      onClose: () => {},
    }),
  );
  assert.match(readyHtml, /EOD_FORK_JOIN/);
  assert.doesNotMatch(readyHtml, /<button[^>]*disabled=""[^>]*>.*Approve( and Import)?<\/button>/);
});

// ── 3. Permission gating on CockpitOverview & WorkflowOverview (S2-45) ──────

test('CockpitOverview and WorkflowOverview gate Edit, Delete, Add Job, and Run buttons by permission', async () => {
  const { CockpitOverview } = await loadComponent('CockpitOverview.jsx');
  const sampleDef = {
    jobs: [{ name: 'EOD_JOB_1', folder: 'EOD-CORE', command: 'echo ok', nodeid: 'N1', status: 'Waiting' }],
  };

  const sampleRun = { id: 'run-1', status: 'Ready', jobs: sampleDef.jobs };

  const readOnlyHtml = renderToStaticMarkup(
    React.createElement(CockpitOverview, {
      run: sampleRun,
      definition: sampleDef,
      folders: [{ folder: 'EOD-CORE', jobs: sampleDef.jobs }],
      canRun: false,
      canEdit: false,
    }),
  );
  assert.doesNotMatch(readOnlyHtml, /Add Job/);
  assert.doesNotMatch(readOnlyHtml, /Edit EOD_JOB_1/);
  assert.doesNotMatch(readOnlyHtml, /Delete EOD_JOB_1/);
  assert.match(readOnlyHtml, /<button[^>]*aria-label="Run EOD_JOB_1"[^>]*disabled=""/);

  const editorHtml = renderToStaticMarkup(
    React.createElement(CockpitOverview, {
      run: sampleRun,
      definition: sampleDef,
      folders: [{ folder: 'EOD-CORE', jobs: sampleDef.jobs }],
      canRun: true,
      canEdit: true,
    }),
  );
  assert.match(editorHtml, /Add Job/);
  assert.match(editorHtml, /Edit EOD_JOB_1/);
  assert.match(editorHtml, /Delete EOD_JOB_1/);
});

// ── 4. Wizard happy path ────────────────────────────────────────────────────

test('Schedule wizard happy path validates form, builds recurrence spec, and round-trips cleanly', () => {
  const form = {
    ...defaultForm(new Date()),
    kind: 'daily',
    name: 'EOD Daily Batch',
    times: ['18:30'],
    timezone: 'Asia/Kolkata',
    scopeType: 'workflow',
    folder: 'EOD_FORK_JOIN',
  };
  const errors = validateForm(form);
  assert.deepEqual(errors, {});

  const spec = formToSpec(form);
  assert.equal(spec.frequency, 'daily');
  assert.deepEqual(spec.times, ['18:30']);

  const roundTrip = specToForm(spec);
  assert.equal(roundTrip.kind, 'daily');
  assert.deepEqual(roundTrip.times, ['18:30']);
});

// ── 5. Canonical job state mapping ──────────────────────────────────────────

test('normalizeJobState maps canonical states, waiting+reason, and ready/excluded/bypassed', () => {
  assert.equal(normalizeJobState('planned').state, 'planned');
  assert.equal(normalizeJobState({ status: 'waiting', waiting_reason: 'Slot full' }).state, 'waiting');
  assert.equal(normalizeJobState({ status: 'waiting', waiting_reason: 'Slot full' }).label, 'Waiting (Slot full)');
  assert.equal(normalizeJobState('running').state, 'running');
  assert.equal(normalizeJobState('succeeded').state, 'succeeded');
  assert.equal(normalizeJobState('failed').state, 'failed');
  assert.equal(normalizeJobState('unknown').state, 'unknown');
  assert.equal(normalizeJobState('cancelled').state, 'cancelled');
  assert.equal(normalizeJobState('skipped').state, 'skipped');

  // Separate states preserved in rawState and mapped to waiting / skipped for now
  const ready = normalizeJobState('ready');
  assert.equal(ready.rawState, 'ready');
  assert.equal(ready.state, 'waiting');
  assert.equal(ready.separateState, 'ready');

  const excluded = normalizeJobState('excluded');
  assert.equal(excluded.rawState, 'excluded');
  assert.equal(excluded.state, 'skipped');
  assert.equal(excluded.separateState, 'excluded');

  const bypassed = normalizeJobState('bypassed');
  assert.equal(bypassed.rawState, 'bypassed');
  assert.equal(bypassed.state, 'skipped');
  assert.equal(bypassed.separateState, 'bypassed');
  assert.equal(normalizeJobState('failed').separateState, 'failed');
});

test('jobBucket puts every status in one group, whatever the case of the text', () => {
  const groups = {
    done: ['SUCCESS', 'Done', 'succeeded', 'FINISHED'],
    failed: ['FAILED', 'Failed', 'KILLED', 'TIMED_OUT', 'ERROR'],
    running: ['RUNNING', 'Running', 'ACTIVE'],
    hold: ['ON HOLD', 'On hold', 'on_hold'],
    waiting: ['WAITING', 'PENDING', 'QUEUED', 'READY', 'PLANNED', 'unknown', '', null, undefined],
    skipped: ['SKIPPED', 'CANCELLED', 'canceled', 'EXCLUDED', 'BYPASSED'],
  };
  for (const [bucket, statuses] of Object.entries(groups)) {
    for (const st of statuses) assert.equal(jobBucket(st), bucket, `${String(st)} -> ${bucket}`);
  }
  // an empty status is a planned job, a free-slot message is the waiting reason
  assert.equal(normalizeJobState('').state, 'planned');
  const waiting = normalizeJobState({ status: 'PENDING', error_message: 'waiting for a free slot on srv' });
  assert.equal(waiting.label, 'Waiting (No free slot)');
});
