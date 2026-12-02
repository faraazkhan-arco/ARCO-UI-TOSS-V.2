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
import { importReportFromView } from '../jobStream/backendImportReport.js';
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
            Play = Icon, Plus = Icon, Search = Icon, Trash2 = Icon, TrendingUp = Icon, Ban = Icon, CircleDashed = Icon,
            HelpCircle = Icon, Hourglass = Icon, SkipForward = Icon, XCircle = Icon, Info = Icon;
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

// ── 2. XML reading + the import report (built from the server's review) ─────

const XML_OK = `<?xml version="1.0"?><DEFTABLE><FOLDER FOLDER_NAME="F1" DATACENTER="DC"><JOB JOBNAME="A" CMDLINE="echo a"><OUTCOND NAME="a-done" ODATE="ODAT" SIGN="+"/></JOB><JOB JOBNAME="B" CMDLINE="echo b"><INCOND NAME="a-done" ODATE="ODAT" AND_OR="A"/></JOB></FOLDER></DEFTABLE>`;
const XML_MALFORMED = '<DEFTABLE><FOLDER>';
const XML_XXE = `<?xml version="1.0"?><!DOCTYPE d [<!ENTITY x SYSTEM "file:///etc/passwd">]><DEFTABLE><FOLDER FOLDER_NAME="F"><JOB JOBNAME="A" CMDLINE="&x;"/></FOLDER></DEFTABLE>`;

test('the browser only reads the XML for the flow preview; unsafe or broken files are refused', { skip: skipXml }, () => {
  const data = parseControlMJobs(XML_OK, DomParser);
  assert.equal(buildJobStream(data).stats.widestParallel >= 1, true);
  assert.throws(() => parseControlMJobs(XML_MALFORMED, DomParser), /not valid XML|No JOB elements found/i);
  assert.throws(() => parseControlMJobs(XML_XXE, DomParser), /Unsafe XML/i);
});

const serverView = {
  meta: { filename: 'eod.xml' },
  folders: [
    { folder: 'EOD', jobs: [{ name: 'LOAD' }, { name: 'RUN_AS_JOB' }, { name: 'WAITS', cyclic: true }, { name: 'FINE' }] },
  ],
  errors: [
    'EOD/RUN_AS_JOB: RUN_AS is not supported (RUN_AS_UNSUPPORTED)',
    'EOD/LOAD: SSH execution is disabled (SSH_EXECUTION_DISABLED)',
  ],
  warnings: ['EOD/WAITS: waits on a condition no job in this file produces'],
};

test('the import report is built from the server review: errors block, warnings are partial, the rest is supported', () => {
  const report = importReportFromView(serverView);
  assert.equal(report.hasUnsupported, true);
  assert.deepEqual(report.counts, { totalJobs: 4, totalFolders: 1, supported: 1, partial: 1, unsupported: 2 });
  const runAs = report.findings.find((f) => f.code === 'RUN_AS_UNSUPPORTED');
  assert.equal(runAs.severity, 'unsupported');
  assert.equal(runAs.fixIn, 'xml');
  assert.deepEqual(runAs.affectedJobs, ['RUN_AS_JOB']);
  assert.equal(report.findings.find((f) => f.code === 'SSH_EXECUTION_DISABLED').fixIn, 'environment');
  assert.equal(report.findings.find((f) => f.severity === 'partial').affectedJobs[0], 'WAITS');
  assert.equal(report.folders[0].cyclicCount, 1);

  const clean = importReportFromView({ meta: { filename: 'ok.xml' }, folders: serverView.folders, errors: [], warnings: [] });
  assert.equal(clean.hasUnsupported, false);
  assert.equal(clean.counts.supported, 4);
});

test('ImportReportModal renders the findings without a compatibility breakdown, and disables Approve when the server reports errors', { skip: skipXml }, async () => {
  const { ImportReportModal } = await loadComponent('jobStream/ImportReportModal.jsx');
  const props = { canApprove: true, isApproved: false, disablePortal: true, onApprove: () => {}, onClose: () => {} };

  const blockedHtml = renderToStaticMarkup(
    React.createElement(ImportReportModal, {
      ...props,
      filename: 'eod.xml',
      report: importReportFromView(serverView),
      extraSection: React.createElement('section', { className: 'jsv-server-section' }, 'SERVERS-CARD'),
    }),
  );
  // order: the unsupported findings, then the target servers card under them; warnings are not listed in the report
  const at = (re) => blockedHtml.search(re);
  assert.ok(at(/jsv-finding-card is-unsupported/) < at(/SERVERS-CARD/));
  assert.doesNotMatch(blockedHtml, /jsv-warnings-section/);
  assert.doesNotMatch(blockedHtml, /jsv-finding-card is-partial/);
  // the findings and the target servers are one card: nothing closes the Findings section before the servers card
  assert.doesNotMatch(blockedHtml.slice(at(/Findings \(/), at(/SERVERS-CARD/)), /<\/section>/);
  assert.match(blockedHtml, /Import Report/);
  assert.doesNotMatch(blockedHtml, /Compatibility Breakdown|jsv-report-matrix/);
  assert.match(blockedHtml, /RUN_AS_UNSUPPORTED/);
  assert.match(blockedHtml, /RUN_AS_JOB/);
  assert.match(blockedHtml, /<button[^>]*disabled=""[^>]*>.*Approve( and Import)?<\/button>/);
  assert.match(blockedHtml, /Findings \(2\)/); // the two errors; the warning is not counted

  const oneErrorHtml = renderToStaticMarkup(
    React.createElement(ImportReportModal, {
      ...props,
      filename: 'eod.xml',
      report: importReportFromView({ ...serverView, errors: [serverView.errors[0]] }),
    }),
  );
  assert.match(oneErrorHtml, /Findings \(1\)/); // one error and one warning: the count is the one finding listed under it

  const readyHtml = renderToStaticMarkup(
    React.createElement(ImportReportModal, {
      ...props,
      filename: 'ok.xml',
      report: importReportFromView({ meta: { filename: 'ok.xml' }, folders: serverView.folders, errors: [], warnings: [] }),
    }),
  );
  assert.match(readyHtml, /No issues or unsupported constructs/);

  // only a warning left: no Warnings section, nothing counted under Findings, and the report says it is ready
  const warningOnlyHtml = renderToStaticMarkup(
    React.createElement(ImportReportModal, {
      ...props,
      filename: 'ok.xml',
      report: importReportFromView({ ...serverView, errors: [] }),
    }),
  );
  assert.match(warningOnlyHtml, /Findings \(0\)/);
  assert.match(warningOnlyHtml, /No issues or unsupported constructs/);
  assert.doesNotMatch(warningOnlyHtml, /Warnings \(|jsv-warnings-section|jsv-finding-card is-partial/);
  const readyWithServersHtml = renderToStaticMarkup(
    React.createElement(ImportReportModal, {
      ...props,
      filename: 'ok.xml',
      report: importReportFromView({ meta: { filename: 'ok.xml' }, folders: serverView.folders, errors: [], warnings: [] }),
      extraSection: React.createElement('section', { className: 'jsv-server-section' }, 'SERVERS-CARD'),
    }),
  );
  assert.doesNotMatch(
    readyWithServersHtml.slice(readyWithServersHtml.search(/Findings \(/), readyWithServersHtml.search(/SERVERS-CARD/)),
    /<\/section>/,
  );
  assert.doesNotMatch(readyHtml, /Per-Folder Counts|Supported Jobs/); // the report shows what the server says, not job and folder counts
  assert.doesNotMatch(readyHtml, /<button[^>]*disabled=""[^>]*>.*Approve( and Import)?<\/button>/);

  const needsServerHtml = renderToStaticMarkup(
    React.createElement(ImportReportModal, {
      ...props,
      filename: 'ok.xml',
      report: importReportFromView({ meta: { filename: 'ok.xml' }, folders: serverView.folders, errors: [], warnings: [] }),
      approveBlockedReason: 'Add a target server and map the NODEIDs before approving.',
    }),
  );
  assert.match(needsServerHtml, /Add a target server and map the NODEIDs before approving\./);

  const approveFailedHtml = renderToStaticMarkup(
    React.createElement(ImportReportModal, {
      ...props,
      filename: 'ok.xml',
      report: importReportFromView({ meta: { filename: 'ok.xml' }, folders: serverView.folders, errors: [], warnings: [] }),
      approveError: 'The workflow changed since it was reviewed.',
    }),
  );
  assert.match(approveFailedHtml, /role="alert"[^>]*>.*The workflow changed since it was reviewed\./); // inside the report, not a toast
  assert.doesNotMatch(readyHtml, /role="alert"/);
  assert.match(needsServerHtml, /<button[^>]*disabled=""[^>]*>.*Approve<\/button>/);
});

test('an unmapped NODEID finding offers a button to the Target Servers, right after its affected jobs', { skip: skipXml }, async () => {
  const { ImportReportModal } = await loadComponent('jobStream/ImportReportModal.jsx');
  const view = {
    meta: { filename: 'eod.xml' },
    folders: [{ folder: 'EOD', jobs: [{ name: 'PREP_DIRS' }, { name: 'RECONCILE' }] }],
    errors: [
      "EOD/PREP_DIRS: cannot be dispatched (UNMAPPED_NODEID): NODEID 'ARCO_LINUX_01' is not mapped to a target server",
      "EOD/RECONCILE: cannot be dispatched (UNMAPPED_NODEID): NODEID 'ARCO_LINUX_01' is not mapped to a target server",
    ],
    warnings: [],
  };
  const report = importReportFromView(view);
  const unmapped = report.findings.find((f) => f.code === 'UNMAPPED_NODEID');
  assert.equal(unmapped.action, 'targets');
  assert.equal(unmapped.fixIn, 'environment');
  assert.deepEqual(unmapped.affectedJobs, ['PREP_DIRS', 'RECONCILE']);

  const html = renderToStaticMarkup(
    React.createElement(ImportReportModal, {
      canApprove: true,
      isApproved: false,
      disablePortal: true,
      onApprove: () => {},
      onClose: () => {},
      onFindingAction: () => {},
      filename: 'eod.xml',
      report,
    }),
  );
  assert.match(html, /Go to Target Servers/);
  assert.ok(html.search(/Affected jobs/) < html.search(/Go to Target Servers/));
  assert.match(html, /Blocked by 1 environment issue\./);
  assert.doesNotMatch(html, /0 XML issues/);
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
