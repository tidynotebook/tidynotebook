/** Require success for selected jobs and skipped for all other jobs.
 * @param {Record<string, { result: string, outputs?: Record<string, string> }>} jobs */
export function checkResults(jobs) {
  const scope = jobs.scope?.outputs;
  if (!['true', 'false'].includes(scope?.workflows ?? ''))
    throw new Error('Change scope has no valid workflows output.');
  const selected = {
    scope: true,
    static: true,
    build: true,
    unit: true,
    workflows: scope?.workflows === 'true',
  };
  for (const [name, required] of Object.entries(selected)) {
    if (jobs[name]?.result !== (required ? 'success' : 'skipped'))
      throw new Error(`${name} has no passing result for its selected scope.`);
  }
}

if (import.meta.main) checkResults(JSON.parse(process.env.RESULTS ?? '{}'));
