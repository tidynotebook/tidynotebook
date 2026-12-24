import { settlesWithin, startWaitMs } from '../lib/start-wait.ts';
import { isServerFailure } from './routing.ts';

/** What the answer to an address of the application needs from the worker. */
export type PagePorts = {
  /** The page of this build, or `undefined` when the device holds none. */
  readonly cachedPage: () => Promise<Response | undefined>;
  /** Hears that the server answered with a page. */
  readonly opened: () => void;
};

/**
 * Answers an address of the application with the page of the server, and with
 * the page of the device when the server fails or does not answer in time.
 */
export async function servePage(
  network: Promise<Response>,
  { cachedPage, opened }: PagePorts,
): Promise<Response> {
  if (!(await settlesWithin(network, startWaitMs))) {
    const page = await cachedPage();
    if (page !== undefined) return page;
  }
  const answer = await network;
  if (isServerFailure(answer.status)) return (await cachedPage()) ?? answer;
  if (answer.ok) opened();
  return answer;
}
