const COMMAND_CODES = new Set([
  'SSH_COMMAND_NOT_PERMITTED',
  'INTERPRETER_NOT_SUPPORTED',
  'PROGRAM_OUTSIDE_SCRIPT_ROOTS',
  'CWD_OUTSIDE_WORK_ROOTS',
]);
const NODEID_CODES = new Set(['MISSING_NODEID', 'BLANK_NODEID', 'INVALID_NODEID']);
const RUN_AS_CODES = new Set(['RUN_AS_UNSUPPORTED']);

const FULL_PATH_EXAMPLE = '/bin/sh -c "echo ok"';

export function listText(items, max = 4) {
  if (items.length <= max) return items.join(', ');
  return `${items.slice(0, max).join(', ')} +${items.length - max} more`;
}

const codeOf = (job) => String(job?.target?.code || '').trim().toUpperCase();
const reasonOf = (job) => String(job?.target?.message || '').trim().replace(/\.+$/, '');

export function isJobProblem(job) {
  const code = codeOf(job);
  return COMMAND_CODES.has(code) || NODEID_CODES.has(code) || RUN_AS_CODES.has(code);
}

export function refusedJobs(jobs) {
  const refused = (Array.isArray(jobs) ? jobs : []).filter((j) => j?.target && j.target.ok === false);
  return {
    jobProblems: refused.filter(isJobProblem),
    serverProblems: refused.filter((j) => !isJobProblem(j)),
  };
}

export function jobFixHint(job) {
  const code = codeOf(job);
  if (NODEID_CODES.has(code)) return 'Edit the job and set a valid Node ID.';
  if (RUN_AS_CODES.has(code)) return 'Edit the job and clear its Run As user.';
  if (reasonOf(job).includes('EXECUTABLE_NOT_ABSOLUTE')) {
    return `Edit the job's command: the program must be a full path, e.g. ${FULL_PATH_EXAMPLE}.`;
  }
  return "Edit the job's command.";
}

export function jobProblemMessage(jobs) {
  if (!jobs.length) return '';
  if (jobs.length === 1) {
    const j = jobs[0];
    const reason = reasonOf(j);
    return `Cannot run: job "${j.name}" is not allowed to run (${codeOf(j)})${reason ? `: ${reason}` : ''}. ${jobFixHint(j)}`;
  }
  const names = [...new Set(jobs.map((j) => j.name))];
  return `Cannot run: ${names.length} jobs are not allowed to run: ${listText(names)}. See Flow > Problems to fix for each reason, then edit those jobs.`;
}

export function serverProblemMessage(jobs) {
  if (!jobs.length) return '';
  const nodes = [...new Set(jobs.map((j) => `${j.nodeid || j.name} (${codeOf(j) || 'NOT_READY'})`))];
  if (nodes.length === 1) {
    const j = jobs[0];
    const reason = reasonOf(j);
    return `Cannot run: the target server for Node ID "${j.nodeid || j.name}" is not ready (${codeOf(j) || 'NOT_READY'})${reason ? `: ${reason}` : ''}. Check it in the Target Server tab.`;
  }
  return `Cannot run: target servers for ${nodes.length} Node IDs are not ready: ${listText(nodes)}. Check them in the Target Server tab.`;
}

export function refusalMessage(jobs) {
  const { jobProblems, serverProblems } = refusedJobs(jobs);
  return jobProblemMessage(jobProblems) || serverProblemMessage(serverProblems);
}
