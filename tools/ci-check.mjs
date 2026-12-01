/** Require success for selected jobs and skipped for all other jobs.
 * @param {Record<string, { result: string, outputs?: Record<string, string> }>} jobs
 * @param {boolean} main */
export function checkResults(jobs, main = false) {
  const scope = jobs.scope?.outputs;
  for (const key of ['source', 'image', 'workflows']) {
    if (!['true', 'false'].includes(scope?.[key] ?? ''))
      throw new Error(`Change scope has no valid ${key} output.`);
  }
  const selected = {
    scope: true,
    static: true,
    unit: scope?.source === 'true',
    integration: scope?.source === 'true',
    image: scope?.image === 'true' && !main,
    image_main: scope?.image === 'true' && main,
    image_arm64: scope?.image === 'true',
    notice_browser: scope?.source === 'true',
    workflows: scope?.workflows === 'true',
  };
  for (const [name, required] of Object.entries(selected)) {
    if (jobs[name]?.result !== (required ? 'success' : 'skipped'))
      throw new Error(`${name} has no passing result for its selected scope.`);
  }
}

if (import.meta.main)
  checkResults(
    JSON.parse(process.env.RESULTS ?? '{}'),
    process.env.MAIN === 'true',
  );
