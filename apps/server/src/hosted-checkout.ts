import { responseValidator } from '@notesapp/api-contract';

const jsonMediaType = 'application/json';

export async function sendHostedCheckout(
  address: string,
  token: string,
  operation: unknown,
): Promise<unknown> {
  const url = new URL(address);
  url.search = '';
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': jsonMediaType },
    body: JSON.stringify({ token, operation }),
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) return null;

  const result: unknown = await response.json();
  const accepts = responseValidator('openHostedCheckout', 200, jsonMediaType);
  return accepts?.(result) ? result : null;
}
