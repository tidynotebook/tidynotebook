/** How long work may wait for the server after the latest edit. */
export const syncWaitGraceMs = 4000;

/**
 * How long work may wait for the server in all, so a person whose words do
 * not arrive during a long time of typing is not told that all is saved.
 */
export const syncWaitCapMs = 30_000;
