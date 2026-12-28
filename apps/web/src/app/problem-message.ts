import {
  problemCode,
  problemLimit,
  problemSentence,
  problemStatus,
} from '../lib/problem-text.ts';
import { webLogger } from '../logging.ts';

/**
 * Turns a generated failure into one plain sentence for the person.
 *
 * The sentence never carries a problem code, a status number, a note
 * identifier, or note content. The code goes to the browser console, where
 * it is available for a report without reaching the screen.
 */
export function problemMessage(error: unknown): string {
  const knownCode = problemCode(error);
  const knownStatus = problemStatus(error);
  if (knownCode !== null)
    webLogger.emit('web.problem', { problemCode: knownCode });
  return problemSentence(knownCode, knownStatus, problemLimit(error));
}

/**
 * The failure of a short form, which keeps no work on the device.
 *
 * A request with no answer has its own sentence, short enough for one line
 * below a field on a phone.
 */
export function formFailure(error: unknown): string {
  const code = problemCode(error);
  return code === null || code === 'transport_failed'
    ? 'The server could not be reached. Try again.'
    : problemMessage(error);
}
