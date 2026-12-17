/**
 * The setup status that the sign-in page shows first.
 *
 * The page asked for it after its module arrived and the account answered,
 * so a person with no session waited for three answers one after another. A
 * start that probably ends at sign-in asks for it at once.
 */
import { getSetupStatus } from '@tidynotebook/api-client';

type SetupAnswer = ReturnType<typeof getSetupStatus<false>>;

/** How long the first answer counts, in milliseconds. */
const freshMs = 30_000;

let first: { readonly answer: SetupAnswer; readonly at: number } | null = null;

/** Whether a start at this address with no session shows the sign-in page. */
export function startsAtSignIn(pathname: string): boolean {
  return (
    pathname === '/' || pathname === '/login' || pathname.startsWith('/w/')
  );
}

/** Asks for the status before the sign-in page renders. */
export function askSetupStatus(read: () => SetupAnswer = getSetupStatus): void {
  first = { answer: read(), at: Date.now() };
}

/** The status that the start asked for, one time, or a new read. */
export function readSetupStatus(
  read: () => SetupAnswer = getSetupStatus,
): SetupAnswer {
  const asked = first;
  first = null;
  return asked !== null && Date.now() - asked.at < freshMs
    ? asked.answer
    : read();
}
