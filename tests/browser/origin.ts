import { readFileSync } from 'node:fs';

function developmentOrigin(): string {
  try {
    return readFileSync('.local-app/dev/origin', 'utf8').trim();
  } catch {
    throw new Error(
      'This worktree has no application. Start it with "pnpm dev", or set BROWSER_TEST_ORIGIN.',
    );
  }
}

/** The application that a browser script opens: the one of this worktree. */
export const origin = process.env.BROWSER_TEST_ORIGIN ?? developmentOrigin();

/** The same address, for a script that reads the files of the build. */
export async function builtOrigin(): Promise<string> {
  // Only the build has the service worker.
  const worker = await fetch(`${origin}/service-worker.js`);
  if (!worker.headers.get('content-type')?.includes('javascript'))
    throw new Error(
      'This script needs the built application. Start it with "pnpm preview".',
    );
  return origin;
}
