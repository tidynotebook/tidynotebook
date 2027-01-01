/** Which running copy of which build writes the hosted plan of an account. */
export type WriterIdentity = {
  readonly replicaId: string | null;
  readonly deploymentId: string | null;
  readonly buildCommit: string | null;
};

function identifier(value: string | undefined): string | null {
  return value !== undefined && /^[A-Za-z0-9._:-]{1,128}$/.test(value)
    ? value
    : null;
}

export function readWriterIdentity(
  environment: Readonly<Record<string, string | undefined>>,
): WriterIdentity {
  const commit = environment['TIDYNOTEBOOK_BUILD_COMMIT'] ?? '';
  return {
    replicaId: identifier(environment['RAILWAY_REPLICA_ID']),
    deploymentId: identifier(environment['RAILWAY_DEPLOYMENT_ID']),
    buildCommit: /^[a-f0-9]{40}$/.test(commit) ? commit : null,
  };
}
