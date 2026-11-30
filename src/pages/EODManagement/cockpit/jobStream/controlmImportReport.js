/**
 * Pure import-report analysis for Control-M XML uploads (C4).
 * Produces per-folder counts, supported/partial/unsupported capability lists,
 * and findings with affected jobs. Approval is blocked while any unsupported finding exists.
 */

const SUPPORTED_TASKTYPES = new Set(['COMMAND', 'DUMMY', 'SMART TABLE', 'FOLDER', 'SMART_FOLDER', 'SUB-TABLE']);
const ADD_SIGNS = new Set(['ADD', '+', '']);

const normalizeTime = (hhmm) => {
  const s = String(hhmm ?? '').trim();
  if (!/^\d{4}$/.test(s)) return null;
  const hh = Number(s.slice(0, 2));
  const mm = Number(s.slice(2, 4));
  if (hh > 23 || mm > 59) return null;
  return hh * 60 + mm;
};

const isCrossMidnight = (fromTime, toTime) => {
  const fromMin = normalizeTime(fromTime);
  const toMin = normalizeTime(toTime);
  return fromMin !== null && toMin !== null && fromMin > toMin;
};

/**
 * Detect strongly connected / cyclic dependencies among parsed jobs using DFS.
 * Returns array of job names participating in a cycle.
 */
function findCyclicDependencies(jobs) {
  const producers = new Map();
  for (const j of jobs) {
    for (const c of j.outConditions || []) {
      if (!ADD_SIGNS.has(String(c.sign || 'ADD').toUpperCase())) continue;
      if (!producers.has(c.name)) producers.set(c.name, []);
      producers.get(c.name).push(j.name);
    }
  }

  const adj = new Map(jobs.map((j) => [j.name, new Set()]));
  for (const j of jobs) {
    for (const c of j.inConditions || []) {
      for (const pred of producers.get(c.name) || []) {
        if (!adj.has(pred)) adj.set(pred, new Set());
        adj.get(pred).add(j.name);
      }
    }
  }

  const state = new Map(); // 0/undefined = unvisited, 1 = visiting, 2 = done
  const inCycle = new Set();
  const stack = [];

  const dfs = (u) => {
    state.set(u, 1);
    stack.push(u);
    for (const v of adj.get(u) || []) {
      const st = state.get(v);
      if (st === 1) {
        const idx = stack.indexOf(v);
        for (let i = idx; i < stack.length; i += 1) {
          inCycle.add(stack[i]);
        }
      } else if (!st) {
        dfs(v);
      }
    }
    stack.pop();
    state.set(u, 2);
  };

  for (const j of jobs) {
    if (!state.get(j.name)) dfs(j.name);
  }
  return [...inCycle];
}

/**
 * Analyze a parsed Control-M export (from `parseControlMJobs`) and optional backend workflow view.
 */
export function analyzeControlMImport(parsedData, backendView = null) {
  const allJobs = parsedData?.jobs || [];
  const executableJobs = allJobs.filter((j) => !j.isFolder);
  const findings = [];

  const jobSeverity = new Map(); // jobName -> 'unsupported' | 'partial' | 'supported'
  const markJob = (jobName, sev) => {
    const prev = jobSeverity.get(jobName);
    if (prev === 'unsupported') return;
    if (sev === 'unsupported' || (sev === 'partial' && prev !== 'unsupported')) {
      jobSeverity.set(jobName, sev);
    } else if (!prev) {
      jobSeverity.set(jobName, 'supported');
    }
  };
  for (const j of executableJobs) markJob(j.name, 'supported');

  // 1. Duplicate JOBNAME (unsupported / blocking)
  const nameCounts = new Map();
  for (const j of executableJobs) {
    nameCounts.set(j.name, (nameCounts.get(j.name) || 0) + 1);
  }
  const duplicateNames = [...nameCounts.entries()].filter(([, c]) => c > 1).map(([n]) => n);
  if (duplicateNames.length > 0) {
    for (const n of duplicateNames) markJob(n, 'unsupported');
    findings.push({
      id: 'duplicate-jobname',
      severity: 'unsupported',
      code: 'DUPLICATE_JOBNAME',
      title: 'Duplicate JOBNAME detected',
      description: 'Each job in a Control-M import must have a unique JOBNAME for deterministic scheduling and dependency tracking.',
      affectedJobs: duplicateNames,
    });
  }

  // 2. Dependency cycles (unsupported / blocking)
  const cycleJobs = findCyclicDependencies(executableJobs);
  if (cycleJobs.length > 0) {
    for (const n of cycleJobs) markJob(n, 'unsupported');
    findings.push({
      id: 'dependency-cycle',
      severity: 'unsupported',
      code: 'DEPENDENCY_CYCLE',
      title: 'Circular dependency detected',
      description: 'Jobs form a dependency cycle and cannot be topologically ordered for execution.',
      affectedJobs: cycleJobs,
    });
  }

  // 3. Unsupported TASKTYPE (unsupported / blocking)
  const unsupportedTypeJobs = executableJobs.filter(
    (j) => j.tasktype && !SUPPORTED_TASKTYPES.has(String(j.tasktype).trim().toUpperCase()),
  );
  if (unsupportedTypeJobs.length > 0) {
    for (const j of unsupportedTypeJobs) markJob(j.name, 'unsupported');
    findings.push({
      id: 'unsupported-tasktype',
      severity: 'unsupported',
      code: 'UNSUPPORTED_TASKTYPE',
      title: 'Unsupported Control-M TASKTYPE',
      description: `Only Command, Dummy, and SMART Table definitions are supported (${[
        ...new Set(unsupportedTypeJobs.map((j) => j.tasktype)),
      ].join(', ')} found).`,
      affectedJobs: unsupportedTypeJobs.map((j) => j.name),
    });
  }

  // 4. Missing CMDLINE on Command jobs (unsupported / blocking)
  const missingCmdJobs = executableJobs.filter(
    (j) => String(j.tasktype || 'Command').trim().toUpperCase() === 'COMMAND' && !String(j.cmd || '').trim(),
  );
  if (missingCmdJobs.length > 0) {
    for (const j of missingCmdJobs) markJob(j.name, 'unsupported');
    findings.push({
      id: 'missing-command',
      severity: 'unsupported',
      code: 'MISSING_COMMAND',
      title: 'Command job missing CMDLINE / FILE_NAME',
      description: 'Executable Command jobs require a CMDLINE or FILE_NAME attribute.',
      affectedJobs: missingCmdJobs.map((j) => j.name),
    });
  }

  // 5. Backend blocking errors if present
  if (backendView?.errors?.length > 0) {
    // the same problem reported for many jobs ("F/JOB1: cannot be dispatched ...") becomes one finding listing those jobs
    const groups = new Map();
    for (const raw of backendView.errors) {
      const text = String(raw);
      const m = /^([^:]{1,200}?):\s(.*)$/s.exec(text);
      const who = m && m[1].includes('/') ? m[1] : null;
      const what = who ? m[2] : text;
      const g = groups.get(what) ?? { what, jobs: [] };
      if (who) g.jobs.push(who.split('/').pop());
      groups.set(what, g);
    }
    // known server codes: who has to fix them, what to do, and where to go; everything else is shown without advice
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
    };
    let n = 0;
    for (const g of groups.values()) {
      n += 1;
      const serverCode = (/\(([A-Z][A-Z_]+)\)/.exec(g.what) || [])[1];
      const advice = KNOWN[serverCode] || {};
      findings.push({
        ...advice,
        id: `backend-errors-${n}`,
        severity: 'unsupported',
        code: 'BACKEND_VALIDATION_ERROR',
        title: serverCode ? `Server validation error: ${serverCode}` : 'Server validation error',
        description: g.what,
        affectedJobs: g.jobs,
      });
    }
  }

  // 6. Missing external conditions (partial / warning)
  const producedConds = new Set();
  for (const j of allJobs) {
    for (const c of j.outConditions || []) {
      if (ADD_SIGNS.has(String(c.sign || 'ADD').toUpperCase())) {
        producedConds.add(c.name);
      }
    }
  }
  const externalCondJobs = executableJobs.filter((j) =>
    (j.inConditions || []).some((c) => !producedConds.has(c.name)),
  );
  if (externalCondJobs.length > 0) {
    for (const j of externalCondJobs) markJob(j.name, 'partial');
    findings.push({
      id: 'missing-external-condition',
      severity: 'partial',
      code: 'MISSING_EXTERNAL_CONDITION',
      title: 'External in-conditions not produced in this XML',
      description: 'These jobs wait on IN/INCOND conditions that have no matching OUTCOND/DOCOND producer in the uploaded file.',
      affectedJobs: externalCondJobs.map((j) => j.name),
    });
  }

  // 7. Cross-midnight time windows (partial / warning)
  const crossMidnightJobs = executableJobs.filter((j) => isCrossMidnight(j.fromTime, j.toTime));
  if (crossMidnightJobs.length > 0) {
    for (const j of crossMidnightJobs) markJob(j.name, 'partial');
    findings.push({
      id: 'cross-midnight-window',
      severity: 'partial',
      code: 'CROSS_MIDNIGHT_WINDOW',
      title: 'Cross-midnight execution window',
      description: 'FROM_TIME is later than TO_TIME; verify next-day rollover behavior in Schedule settings.',
      affectedJobs: crossMidnightJobs.map((j) => j.name),
    });
  }

  // 8. Cyclic jobs (partial / warning)
  const cyclicJobs = executableJobs.filter((j) => j.cyclic);
  if (cyclicJobs.length > 0) {
    for (const j of cyclicJobs) markJob(j.name, 'partial');
    findings.push({
      id: 'cyclic-jobs',
      severity: 'partial',
      code: 'CYCLIC_JOB',
      title: 'Cyclic job cadence requires review',
      description: 'CYCLIC="1" metadata is imported; confirm recurrence interval in the Schedule tab.',
      affectedJobs: cyclicJobs.map((j) => j.name),
    });
  }

  // Per-folder counts
  const folderMap = new Map();
  for (const j of executableJobs) {
    const fName = j.folder || parsedData?.tableName || 'DEFAULT';
    if (!folderMap.has(fName)) {
      folderMap.set(fName, {
        folder: fName,
        jobCount: 0,
        cyclicCount: 0,
        criticalCount: 0,
        supportedCount: 0,
        partialCount: 0,
        unsupportedCount: 0,
      });
    }
    const row = folderMap.get(fName);
    row.jobCount += 1;
    if (j.cyclic) row.cyclicCount += 1;
    if (j.critical) row.criticalCount += 1;
    const sev = jobSeverity.get(j.name) || 'supported';
    if (sev === 'unsupported') row.unsupportedCount += 1;
    else if (sev === 'partial') row.partialCount += 1;
    else row.supportedCount += 1;
  }

  const folders = [...folderMap.values()].sort((a, b) => a.folder.localeCompare(b.folder));

  // Supported / Partial / Unsupported capability lists
  const supportedList = [
    { label: 'Command & Dummy jobs', count: executableJobs.filter((j) => ['COMMAND', 'DUMMY'].includes(String(j.tasktype || 'Command').toUpperCase())).length },
    { label: 'Folder & SMART Table hierarchy', count: folders.length },
    { label: 'IN/OUT condition dependencies', count: executableJobs.reduce((acc, j) => acc + (j.inConditions?.length || 0) + (j.outConditions?.length || 0), 0) },
  ].filter((x) => x.count > 0);

  const partialList = findings
    .filter((f) => f.severity === 'partial')
    .map((f) => ({ label: f.title, count: f.affectedJobs.length, code: f.code }));

  const unsupportedList = findings
    .filter((f) => f.severity === 'unsupported')
    .map((f) => ({ label: f.title, count: f.affectedJobs.length || 1, code: f.code }));

  const hasUnsupported = findings.some((f) => f.severity === 'unsupported');

  return {
    tableName: parsedData?.tableName || '',
    dataCenter: parsedData?.dataCenter || '',
    folders,
    findings,
    hasUnsupported,
    supportMatrix: {
      supported: supportedList,
      partial: partialList,
      unsupported: unsupportedList,
    },
    counts: {
      totalJobs: executableJobs.length,
      totalFolders: folders.length,
      supported: executableJobs.filter((j) => jobSeverity.get(j.name) === 'supported').length,
      partial: executableJobs.filter((j) => jobSeverity.get(j.name) === 'partial').length,
      unsupported: executableJobs.filter((j) => jobSeverity.get(j.name) === 'unsupported').length,
    },
  };
}
