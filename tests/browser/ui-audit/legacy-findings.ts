const prefix = 'UI audit findings: ';

export async function reportLegacyFindings(
  findings: readonly string[],
): Promise<void> {
  if (findings.length === 0) return;
  await new Promise<void>((resolve, reject) => {
    process.stderr.write(prefix + JSON.stringify(findings) + '\n', (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
  throw new Error(`Browser check reported ${findings.length} findings.`);
}

export function matchLegacyFindings(
  check: string,
  status: number,
  log: string,
  expected: readonly string[],
): void {
  if (status === 0)
    throw new Error(`${check} passed. Remove its expected findings.`);

  const reports = log.split(/\r?\n/).filter((line) => line.startsWith(prefix));
  const report = reports[0];
  if (status !== 1 || reports.length !== 1 || report === undefined)
    throw new Error(
      `${check} exited with status ${status} without one complete finding report.`,
    );
  const actual: unknown = JSON.parse(report.slice(prefix.length));
  if (!Array.isArray(actual) || actual.length === 0)
    throw new Error(`${check} returned an invalid finding report.`);

  const remaining = new Map<string, number>();
  function count(finding: string, delta: number) {
    remaining.set(finding, (remaining.get(finding) ?? 0) + delta);
  }
  for (const finding of expected) count(finding, -1);
  for (const finding of actual) {
    if (typeof finding !== 'string')
      throw new Error(`${check} returned an invalid finding report.`);
    count(finding, 1);
  }
  const differences = [...remaining]
    .filter(([, difference]) => difference !== 0)
    .map(([finding, difference]) =>
      difference > 0
        ? `Unexpected (${difference}): ${finding}`
        : `Remove expected finding (${-difference}): ${finding}`,
    );
  if (differences.length > 0)
    throw new Error(
      `${check} finding report differs.\n${differences.join('\n')}`,
    );
}
