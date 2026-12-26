/**
 * Shows the screen of a start whose file did not load.
 *
 * The page script of `index.html` draws that screen for a failed entry script.
 * A file that the entry loads later gives no such event, so this sends it.
 */
export function reportStartLoadFailure(): void {
  document
    .querySelector('script[type="module"]')
    ?.dispatchEvent(new Event('error'));
}
