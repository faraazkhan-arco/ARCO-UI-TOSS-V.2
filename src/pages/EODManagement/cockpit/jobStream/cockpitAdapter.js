/**
 * The Flow tab already knows each job's predecessors (from the imported workflow), so it feeds the same graph
 * builder the review dialog uses with explicit links instead of condition names. Pure data, no React.
 */
export function streamDataFromCockpit(jobs = [], graph = null) {
  const seen = new Set();
  const list = [];
  jobs.forEach((j) => {
    if (!j?.name || seen.has(j.name)) return;
    seen.add(j.name);
    const folder = String(j.folder || j.group || '').trim();
    list.push({
      id: `job__${j.name}`,
      name: j.name,
      tasktype: j.tasktype || j.type || 'Command',
      isFolder: false,
      application: j.application || j.app || '',
      subApplication: '',
      folderPath: folder ? [folder] : [],
      folder,
      nodeid: j.nodeid || '',
      priority: String(j.priority ?? '1'),
      critical: Boolean(j.critical),
      cyclic: Boolean(j.cyclic),
      runAs: j.run_as || j.runAs || '',
      cmd: j.command || '',
      description: j.description || '',
      inConditions: [],
      outConditions: [],
      rawXml: '',
      status: j.status || '',
      // S2-31: the API's job state and why the job is not running yet (kept in the API's own field names)
      state: j.state || '',
      waiting_reason: j.waiting_reason || '',
      blocked_by: Array.isArray(j.blocked_by) ? j.blocked_by : [],
      durationSeconds: j.duration_seconds ?? null,
    });
  });

  const links = [];
  const have = new Set();
  const add = (source, target) => {
    if (!seen.has(source) || !seen.has(target) || source === target) return;
    const key = `${source}\u0000${target}`;
    if (have.has(key)) return;
    have.add(key);
    links.push({ source: `job__${source}`, target: `job__${target}` });
  };
  (graph?.edges || []).forEach((e) => add(e.source, e.target));
  jobs.forEach((j) => {
    (j.predecessors || []).forEach((p) => add(p, j.name));
    (j.successors || []).forEach((s) => add(j.name, s));
  });

  return { tableName: '', dataCenter: '', jobs: list, links };
}
