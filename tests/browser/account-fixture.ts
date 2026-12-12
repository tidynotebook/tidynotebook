import assert from 'node:assert/strict';
import { signInWithPassword } from '@tidynotebook/api-client';

export const email = 'owner@example.com';
export const password =
  process.env.BROWSER_TEST_PASSWORD ?? 'Workspace notes test 2026!';

export function data<T>(result: {
  data?: T;
  error?: unknown;
  response?: Response;
}) {
  assert.ok(
    result.data,
    `Fixture API ${result.response?.status ?? 'failed'}: ${JSON.stringify(result.error)}`,
  );
  return result.data;
}

export async function signIn(origin: string) {
  const result = await signInWithPassword({
    headers: { origin },
    body: { email, password },
  });
  data(result);
  assert.ok(result.response);
  return {
    origin,
    cookie: result.response.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; '),
  };
}
