/**
 * The failure codes that the interface reads as well as the engine.
 *
 * They have a module of their own, so a screen that reads a code does not load
 * the engine with it.
 */

/**
 * The code of a failure that never reached the server.
 *
 * A request that no server answered has no status, so the engine gives it
 * this code. The interface reads it to tell a lost connection apart from a
 * refusal, because the two need two different sentences and a browser can
 * report that it is online while the connection is already dead.
 */
export const transportFailedCode = 'transport_failed';

/**
 * The code of a download that waits for the next month.
 *
 * A sync snapshot past the download limit of the account or the cap of the
 * installation answers it with 429. The limit holds until the next month in
 * UTC, so a try again within one run cannot pass it, and the interface
 * states this cause and not a lost connection.
 */
export const downloadLimitCode = 'download_limit';
