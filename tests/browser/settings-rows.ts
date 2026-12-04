import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const session = process.env.BROWSER_TEST_SESSION;
const workspace = process.env.SETTINGS_WORKSPACE_ID;
assert.ok(
  session && workspace,
  'Set BROWSER_TEST_SESSION and SETTINGS_WORKSPACE_ID.',
);
const origin = process.env.BROWSER_TEST_ORIGIN ?? 'http://localhost:3000';

function browser(...args: string[]): string {
  return execFileSync(
    'agent-browser',
    ['--session', String(session), ...args],
    {
      timeout: 15_000,
      encoding: 'utf8',
    },
  ).trim();
}

browser('set', 'viewport', '1440', '900');
browser('open', `${origin}/w/${workspace}?settings=account`);
browser('wait', 'button[aria-label="Edit name"]', '--timeout', '10000');

const differences = browser(
  'eval',
  `(() => {
  const edit = document.querySelector('button[aria-label="Edit name"]');
  const name = edit.closest('[data-ui-row]');
  const dividerRight = name.getBoundingClientRect().right -
    parseFloat(getComputedStyle(name, '::after').right);
  const email = name.nextElementSibling.querySelector('[data-setting-control] > span');
  const meter = document.querySelector('[role="meter"][aria-label="Storage"]');
  const storage = meter?.closest('[data-ui-row]')?.querySelector('[data-setting-control] > span');
  const remove = [...document.querySelectorAll('button')].find(
    (button) => button.textContent.trim() === 'Delete account',
  );
  return Object.entries({edit, email, storage, meter, remove})
    .filter(([, element]) => !element || Math.abs(element.getBoundingClientRect().right - dividerRight) > 1)
    .map(([label]) => label);
})()`,
);
assert.equal(
  differences,
  '[]',
  `Controls outside the shared edge: ${differences}`,
);

browser('set', 'viewport', '1440', '520');
browser('find', 'role', 'button', 'click', '--name', 'Edit name', '--exact');
browser(
  'wait',
  '[data-settings-scroll][data-scroll-end-hidden="true"]',
  '--timeout',
  '10000',
);
const footerGap = Number(
  browser(
    'eval',
    `(() => {
  const scroller = document.querySelector('[data-settings-scroll]');
  return scroller.closest('.ui-settings-content').getBoundingClientRect().bottom -
    scroller.getBoundingClientRect().bottom;
})()`,
  ),
);
assert.ok(
  Math.abs(footerGap) <= 1,
  `Profile has an empty ${footerGap} px footer gap.`,
);

const dailySettings = `${origin}/api/workspaces/${workspace}/daily-note-settings`;
const longFolder = 'LayoutFixture/' + 'LongFolderName'.repeat(12);
browser(
  'network',
  'route',
  dailySettings,
  '--body',
  JSON.stringify({
    folder: longFolder,
    templateFileId: null,
    openOnStart: false,
    format: 'YYYY-MM-DD',
  }),
);
try {
  browser('set', 'viewport', '1440', '900');
  browser('open', `${origin}/w/${workspace}?settings=daily-notes`);
  const value = 'button[aria-label="Folder"] [data-tooltip^="LayoutFixture/"]';
  browser('wait', value, '--timeout', '10000');
  const iconsKeepSize = browser(
    'eval',
    `(() => {
    const text = document.querySelector(${JSON.stringify(value)});
    const icons = [...text.parentElement.querySelectorAll('svg')];
    return text.scrollWidth > text.clientWidth && icons.length === 2 && icons.every(
      (icon) => Math.abs(icon.getBoundingClientRect().width - Number(icon.getAttribute('width'))) < 1,
    );
  })()`,
  );
  assert.equal(
    iconsKeepSize,
    'true',
    'The folder text must shorten while both icons keep their size.',
  );
  browser('hover', value);
  browser('wait', '[role="tooltip"]', '--timeout', '5000');
  assert.equal(browser('get', 'text', '[role="tooltip"]'), longFolder);
} finally {
  browser('network', 'unroute', dailySettings);
}

const invitations = `${origin}/api/workspaces/${workspace}/invitations`;
const inviteEmail = 'pending-layout@example.test';
browser(
  'network',
  'route',
  invitations,
  '--body',
  JSON.stringify({
    invitations: [
      {
        invitationId: 'e018efa6-f69a-45ad-9ac3-6b1fc4a0bec3',
        workspaceId: workspace,
        workspaceName: 'Layout test',
        email: inviteEmail,
        role: 'editor',
        inviterName: 'Layout reviewer',
        expiresAt: '2099-01-01T00:00:00.000Z',
        acceptanceMessage: null,
        seatOwnerName: null,
      },
    ],
  }),
);
try {
  browser('set', 'device', 'iPhone 15');
  browser('open', `${origin}/w/${workspace}?settings=members`);
  const trigger = `button[aria-label="Actions for ${inviteEmail}"]`;
  browser('wait', trigger, '--timeout', '10000');
  const geometry = browser(
    'eval',
    `(() => {
    const button = document.querySelector(${JSON.stringify(trigger)});
    const control = button.closest('[data-setting-control]');
    const icon = button.querySelector('svg').getBoundingClientRect();
    const target = button.getBoundingClientRect();
    const tap = document.elementFromPoint(target.left + 2, target.top + target.height / 2);
    return {
      gap: Math.round(control.getBoundingClientRect().right - icon.right),
      width: Math.round(target.width),
      height: Math.round(target.height),
      leftSideTappable: button.contains(tap),
      hasTooltip: button.hasAttribute('data-tooltip') || button.hasAttribute('title'),
    };
  })()`,
  );
  assert.deepEqual(JSON.parse(geometry), {
    gap: 0,
    width: 44,
    height: 44,
    leftSideTappable: true,
    hasTooltip: false,
  });
} finally {
  browser('network', 'unroute', invitations);
  browser('set', 'viewport', '1440', '900');
}
