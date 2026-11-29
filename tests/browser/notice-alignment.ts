import { execFileSync } from 'node:child_process';

const [session, noteUrl, listUrl] = process.argv.slice(2);
if (!session || !noteUrl || !listUrl)
  throw new Error('Pass the browser session name, note URL and All notes URL.');

const browser = (...args: string[]): string => {
  return execFileSync('agent-browser', ['--session', session, ...args], {
    encoding: 'utf8',
    timeout: 15_000,
  });
};

const updateMessage = 'A new version of tidy notebook is ready.';
const storageMessage = 'This browser can remove offline data';

function checkEdges(columnSelector: string, messages: string[]): string {
  const column = document.querySelector(columnSelector);
  if (!column) throw new Error('The content column is missing.');
  const expected = column.getBoundingClientRect();

  const notices = [...document.querySelectorAll('#notes-content [aria-live]')];
  for (const message of messages) {
    const notice = notices.find((element) =>
      element.textContent?.includes(message),
    );
    if (!notice) throw new Error(`The notice is missing. ${message}`);
    const actual = notice.getBoundingClientRect();
    if (
      Math.abs(actual.left - expected.left) > 1 ||
      Math.abs(actual.right - expected.right) > 1
    )
      throw new Error(
        `Expected edges ${expected.left}, ${expected.right}. Found ${actual.left}, ${actual.right}. ${message}`,
      );
  }

  return `Both notices align at ${innerWidth} px.`;
}

function checkColumn(selector: string): void {
  browser('wait', '--timeout', '10000', selector);
  browser('wait', '--timeout', '10000', '--text', updateMessage);
  browser('wait', '--timeout', '10000', '--text', storageMessage);
  process.stdout.write(
    browser(
      'eval',
      `(${checkEdges.toString()})(${JSON.stringify(selector)}, ${JSON.stringify([updateMessage, storageMessage])})`,
    ),
  );
}

browser('open', listUrl);
checkColumn('main .ui-page-column');
const noteLink = `main a[href=${JSON.stringify(new URL(noteUrl).pathname)}]`;
browser('wait', '--timeout', '10000', noteLink);
browser('click', noteLink);
checkColumn('.cm-content > .cm-line');
