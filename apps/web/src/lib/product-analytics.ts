/**
 * The part of product analytics that the first screen loads.
 *
 * A feature calls `track`. Nothing more loads until the signed-in account
 * allows analytics and the browser sends no Do Not Track or Global Privacy
 * Control signal. Then, after the first screen, the client of
 * `./analytics.ts` loads, reads the policy of the server, and takes the
 * events. An event that comes before the client waits in a short queue, and
 * a change of the account, of its choice or of its consent period drops the
 * queue and the client, so no event leaves under an earlier choice.
 */
import type { AnalyticsEventOf, AnalyticsProperties } from '@tidynotebook/core';
import type { AnalyticsClient } from './analytics.ts';

type ClientEvent = AnalyticsEventOf<'client'>;

/** The signals of a browser that asks not to be tracked. */
export type PrivacySignals = {
  readonly doNotTrack?: string | null;
  readonly globalPrivacyControl?: boolean;
};

export function browserRefusesTracking(signals: PrivacySignals): boolean {
  return signals.doNotTrack === '1' || signals.globalPrivacyControl === true;
}

/** The signals of this browser, or none outside a browser. */
export function browserSignals(): PrivacySignals {
  if (typeof navigator === 'undefined') return {};
  return {
    doNotTrack: navigator.doNotTrack,
    globalPrivacyControl:
      Reflect.get(navigator, 'globalPrivacyControl') === true,
  };
}

/** The most events that wait for the client. */
const maxEarly = 20;

let client: AnalyticsClient | null = null;
/** The events that wait for the client, or `null` when none can come. */
let early: (() => void)[] | null = null;

export function track<N extends ClientEvent>(
  name: N,
  properties: AnalyticsProperties<N>,
): void {
  if (client !== null) client.track(name, properties);
  else if (early !== null && early.length < maxEarly)
    early.push(() => client?.track(name, properties));
}

export type MainView = AnalyticsProperties<'ui.view_changed'>['view'];

let lastView: MainView | null = null;
/** The daily note that the person opened last, which shows as `daily`. */
let dailyFile: string | null = null;

/**
 * Hears that the daily notes opened the note of a date. A note that opens
 * on its own at start is not an action of the person, so it counts nothing.
 */
export function openedDaily(fileId: string, automatic: boolean): void {
  if (automatic) return;
  dailyFile = fileId;
  track('daily_note.opened', {});
}

/** The main view of an address of the frame, or `null` for another page. */
export function viewOfPath(pathname: string): MainView | null {
  const [, frame, , section = '', id, ...rest] = pathname.split('/');
  if (frame !== 'w') return null;
  if (section === '' || section === 'folders') return 'notes';
  if (section === 'notes')
    return rest.length > 0 ? null : id === dailyFile ? 'daily' : 'notes';
  return section === 'tasks' || section === 'trash' || section === 'settings'
    ? section
    : null;
}

/**
 * Hears the main view that the frame shows. The first view of a page load
 * is not a change, and another page leaves the last view as it is.
 */
export function viewChanged(view: MainView | null): void {
  if (view === null) return;
  if (lastView !== null && view !== lastView)
    track('ui.view_changed', { view });
  lastView = view;
}

function afterFirstScreen(run: () => void): () => void {
  const timer = setTimeout(run, 2000);
  return () => clearTimeout(timer);
}

/**
 * Loads one client and gives it the events that wait. The answer stops the
 * client and drops what waits.
 */
export function connectAnalytics(
  load: () => Promise<AnalyticsClient>,
  wait: (run: () => void) => () => void = afterFirstScreen,
): () => void {
  let stopped = false;
  let loaded: AnalyticsClient | null = null;
  early = [];
  const cancel = wait(() => {
    load().then(
      (made) => {
        if (stopped) {
          made.stop();
          return;
        }
        loaded = made;
        client = made;
        const waiting = early ?? [];
        early = null;
        for (const run of waiting) run();
      },
      () => {
        if (!stopped) early = null;
      },
    );
  });
  return () => {
    stopped = true;
    cancel();
    if (loaded !== null && client === loaded) client = null;
    early = null;
    loaded?.stop();
  };
}
