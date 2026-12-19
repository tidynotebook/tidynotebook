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
