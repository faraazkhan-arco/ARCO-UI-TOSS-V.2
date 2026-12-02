/**
 * The import report is built ONLY from what the server says about the uploaded workflow (`view.errors`, `view.warnings`,
 * `view.folders`). The browser does not validate the XML itself: the server is the one source of truth, so what the report
 * shows is what the server will enforce when the workflow is approved and run.
 *
 * Severity follows the server: an error blocks the import ("unsupported"), a warning is imported with a note ("partial"),
 * and a job with no message at all is "supported".
 */

// What to do about a known server code, and where
const KNOWN = {
  RUN_AS_UNSUPPORTED: {
    fixIn: 'xml',
    hint: "Remove RUN_AS from these jobs in the XML and upload it again, or let them run as the target server's SSH user.",
  },
  SSH_EXECUTION_DISABLED: {
    fixIn: 'environment',
    hint: 'Switch on "Run commands over SSH" in the Environment tab (Execution settings), then open this report again.',
    action: 'settings',
    actionLabel: 'Open Settings',
  },
  UNMAPPED_NODEID: {
    fixIn: 'environment',
    hint: 'Add a target server in Target Servers and map this NODEID to it, then open this report again.',
    action: 'targets',
    actionLabel: 'Go to Target Servers',
  },
};

/** "FOLDER/JOB: message" -> { job: 'JOB', what: 'message' }; anything else is one message with no job. */
function splitMessage(raw) {
  const text = String(raw);
  const m = /^([^:]{1,200}?):\s(.*)$/s.exec(text);
  const who = m && m[1].includes('/') ? m[1] : null;
  return { job: who ? who.split('/').pop() : null, what: who ? m[2] : text };
}

function group(messages) {
  const groups = new Map();
  for (const raw of messages || []) {
    const { job, what } = splitMessage(raw);
    const g = groups.get(what) ?? { what, jobs: [] };
    if (job) g.jobs.push(job);
    groups.set(what, g);
  }
  return [...groups.values()];
}

const codeOf = (what) => (/\(([A-Z][A-Z_]+)\)/.exec(what) || [])[1];

export function importReportFromView(view) {
  const folderRows = (view?.folders || []).map((f) => ({ folder: f.folder, jobs: f.jobs || [] }));
  const allJobs = folderRows.flatMap((f) => f.jobs);

  const findings = [];
  const severityOf = new Map(); // job name -> 'unsupported' | 'partial'
  const mark = (names, sev) => {
    for (const n of names) {
      if (severityOf.get(n) !== 'unsupported') severityOf.set(n, sev);
    }
  };

  let n = 0;
  for (const g of group(view?.errors)) {
    n += 1;
    const code = codeOf(g.what);
    mark(g.jobs, 'unsupported');
    findings.push({
      ...(KNOWN[code] || {}),
      id: `backend-errors-${n}`,
      severity: 'unsupported',
      code: code || 'BACKEND_VALIDATION_ERROR',
      title: code ? `Server validation error: ${code}` : 'Server validation error',
      description: g.what,
      affectedJobs: g.jobs,
    });
  }
  for (const g of group(view?.warnings)) {
    n += 1;
    const code = codeOf(g.what);
    mark(g.jobs, 'partial');
    findings.push({
      ...(KNOWN[code] || {}),
      id: `backend-warnings-${n}`,
      severity: 'partial',
      code: code || 'BACKEND_WARNING',
      title: code ? `Server warning: ${code}` : 'Server warning',
      description: g.what,
      affectedJobs: g.jobs,
    });
  }

  const folders = folderRows
    .map((f) => {
      const row = {
        folder: f.folder,
        jobCount: f.jobs.length,
        cyclicCount: 0,
        criticalCount: 0,
        supportedCount: 0,
        partialCount: 0,
        unsupportedCount: 0,
      };
      for (const j of f.jobs) {
        if (j.cyclic) row.cyclicCount += 1;
        if (j.critical) row.criticalCount += 1;
        const sev = severityOf.get(j.name);
        if (sev === 'unsupported') row.unsupportedCount += 1;
        else if (sev === 'partial') row.partialCount += 1;
        else row.supportedCount += 1;
      }
      return row;
    })
    .sort((a, b) => String(a.folder).localeCompare(String(b.folder)));

  const count = (sev) => allJobs.filter((j) => severityOf.get(j.name) === sev).length;
  const unsupported = count('unsupported');
  const partial = count('partial');
  const supported = allJobs.length - unsupported - partial;
  const matrix = (sev) =>
    findings
      .filter((f) => f.severity === sev)
      .map((f) => ({ label: f.title, count: f.affectedJobs.length || 1, code: f.code }));

  return {
    tableName: view?.meta?.filename || '',
    dataCenter: '',
    folders,
    findings,
    hasUnsupported: findings.some((f) => f.severity === 'unsupported'),
    supportMatrix: {
      supported: supported > 0 ? [{ label: 'Jobs with no server findings', count: supported }] : [],
      partial: matrix('partial'),
      unsupported: matrix('unsupported'),
    },
    counts: { totalJobs: allJobs.length, totalFolders: folders.length, supported, partial, unsupported },
  };
}
