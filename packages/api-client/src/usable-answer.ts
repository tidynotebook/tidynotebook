/**
 * Whether an answer is one of the service.
 *
 * The connection can end in the middle of an answer, and a network such as the
 * one of a hotel can answer each request with a page of its own. Both have the
 * status 200, but they say nothing about the request, so a caller reads them
 * as no answer.
 */

/** Something else than the service answered. */
export class ForeignAnswerError extends Error {
  constructor() {
    super('The answer did not come from the service.');
    this.name = 'ForeignAnswerError';
  }
}

const pageTypes: ReadonlySet<string> = new Set([
  'text/html',
  'application/xhtml+xml',
]);

/** Refuses an answer to a request below `/api/` that the contract does not have. */
export function serviceAnswer(
  response: Response,
  method: string,
  path: string,
): Response {
  if (!response.ok || method === 'HEAD' || !path.startsWith('/api/'))
    return response;
  const { headers } = response;
  const type = headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  // A stored file can hold no bytes, but a JSON answer always holds some.
  const isEmpty =
    response.status === 200 &&
    headers.get('content-length') === '0' &&
    (type === undefined || type === '' || /[/+]json$/.test(type));
  if (!isEmpty && !pageTypes.has(type ?? '')) return response;
  response.body?.cancel().catch(() => {});
  throw new ForeignAnswerError();
}

/**
 * The status of a call that failed, or 0 when no usable answer came. A call
 * that failed with a 2xx answer had one that nobody can read.
 */
export function failedStatus(response: Response | undefined): number {
  return response === undefined || response.ok ? 0 : response.status;
}
