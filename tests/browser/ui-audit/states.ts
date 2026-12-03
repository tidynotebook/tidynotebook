import assert from 'node:assert/strict';
import type { Locator, Page } from 'playwright-core';
import type { Alignment } from './check.ts';
import type { Fixture } from './fixture.ts';

function expect(locator: Locator, state: 'visible' | 'hidden' = 'visible') {
  return locator.waitFor({ state });
}

type Action = (ui: Screen) => Promise<void>;
export type State = {
  name: string;
  path: string;
  ready: (page: Page) => Locator;
  prepare?: Action;
  act?: Action;
  public?: boolean;
  member?: boolean;
  draft?: boolean;
  pointerMenu?: boolean;
  menuCommands?: readonly string[];
  phoneOnly?: boolean;
  desktopOnly?: boolean;
  viewportHeight?: number;
  keyboard?: (page: Page) => Locator;
  alignment?: Alignment[];
};

export class Screen {
  readonly page: Page;
  readonly phone: boolean;
  constructor(page: Page, phone: boolean) {
    this.page = page;
    this.phone = phone;
  }
  async activate(locator: Locator) {
    const target = locator.filter({ visible: true }).first();
    if (this.phone) await target.tap();
    else await target.click();
  }
  async button(name: string | RegExp, root = this.page.locator('body')) {
    await this.activate(root.getByRole('button', { name, exact: true }));
  }
  async menu(name: string) {
    await this.activate(
      this.page.getByRole('menu').getByText(name, { exact: true }),
    );
  }
  async workspaceMenu() {
    if (this.phone) await this.button('Open navigation');
    await this.button('Workspace: Studio');
    await expect(
      this.page.getByRole('menu').getByText('New workspace', { exact: true }),
    );
  }
  async accountMenu() {
    await this.button('Account: Alex Morgan');
    await expect(
      this.page.getByRole('menu').getByText('Sign out', { exact: true }),
    );
  }
  async composer() {
    await this.button('Add task');
    await expect(this.page.locator('#task-title'));
    await expect(this.page.locator('#task-line kbd'), 'hidden');
  }
  async task(title: string) {
    await this.activate(
      this.page.locator('[data-task-list-row]').filter({ hasText: title }),
    );
    await expect(this.page.getByRole('heading', { name: title, exact: true }));
    await expect(
      this.page.getByRole('button', { name: 'Task actions', exact: true }),
    );
  }
  async dialog(title: string | RegExp) {
    await expect(
      this.page.getByRole('dialog', { name: title, exact: true }).last(),
    );
  }
}

const heading = (name: string | RegExp) => (page: Page) =>
  page.getByRole('heading', { name, exact: true }).first();
const settingsHeading = (name: string) => (page: Page) =>
  page
    .getByRole('heading', { name, exact: true })
    .and(page.locator('.ui-settings-header-title'))
    .first();
const selector = (value: string) => (page: Page) => page.locator(value).first();
const notesReady = heading('All notes');
const noteReady = selector('.cm-content');
const taskRow = selector('[data-task-list-row]');
const taskTabs = [
  ['inbox', 'Inbox'],
  ['today', 'Today'],
  ['upcoming', 'Upcoming'],
  ['completed', 'Completed'],
  ['assigned-to-me', 'Assigned to me'],
  ['assigned-to-others', 'Assigned to others'],
] as const;
const topics = [
  ['account', 'Profile'],
  ['billing', 'Plan and billing'],
  ['devices', 'Devices'],
  ['api-keys-apps', 'API keys and apps'],
  ['appearance', 'Appearance and editor'],
  ['tasks', 'Tasks'],
  ['notifications', 'Notifications'],
  ['offline', 'Offline'],
  ['members', 'Members'],
  ['daily-notes', 'Daily notes'],
  ['templates', 'Templates'],
  ['export-import', 'Export and import'],
  ['accounts', 'Users'],
  ['mail', 'Mail'],
  ['legal', 'Legal documents'],
  ['reports', 'Reports'],
] as const;
const taskAlignment: Alignment[] = [
  {
    scope: 'main',
    reference: '.ui-page-header [aria-controls="task-line"]',
    targets: 'button[aria-label^="Change order of"]',
    edge: 'right',
  },
  {
    scope: 'main',
    reference: '.ui-page-header [aria-controls="task-line"]',
    targets: 'button',
    text: 'Move to today',
    edge: 'right',
    targetInk: true,
  },
];
const deadlineAlignment: Alignment[] = [
  {
    scope: '[role="dialog"]',
    reference: 'input[id$="-phrase"]',
    targets: '[data-ui-row="menu"] .ui-settings-copy',
    edge: 'left',
  },
];
const composerAlignment: Alignment[] = [
  {
    scope: '#task-line',
    reference: '#task-title',
    targets: 'button[aria-label^="Deadline,"] svg',
    edge: 'left',
  },
];
const noteAlignment: Alignment[] = [
  {
    scope: 'main',
    reference: '.cm-content > .cm-line',
    targets: '[role="toolbar"] button[aria-label="Undo"] svg',
    edge: 'left',
    minWidth: 768,
  },
];

function taskPicker(name: RegExp, open: RegExp): Action {
  return async (ui) => {
    await ui.composer();
    const surface = ui.page.locator('#task-line .ui-tree-row');
    const fill = () =>
      surface.evaluate((item) => getComputedStyle(item).backgroundColor);
    const before = await fill();
    await ui.button(name, ui.page.locator('#task-line'));
    await expect(
      ui.page
        .getByRole('dialog', { name: open })
        .or(ui.page.getByRole('menu').or(ui.page.getByRole('listbox')))
        .filter({ visible: true })
        .last(),
    );
    assert.equal(
      await fill(),
      before,
      'The composer surface changes when a picker opens.',
    );
  };
}

function settingsAction(
  label: string | RegExp,
  title: string | RegExp,
): Action {
  return async (ui) => {
    await ui.button(label);
    await expect(
      ui.page.getByRole('heading', { name: title, exact: true }).last(),
    );
  };
}

export function inventory(fixture: Fixture): State[] {
  const { home, personal, plan, meeting, long } = fixture;
  const today = home + '/tasks/today';
  const upcoming = home + '/tasks/upcoming';
  const settings = (topic: string) => today + '?settings=' + topic;
  const noteAction =
    (name: string, title: string): Action =>
    async (ui) => {
      await noteMenu(ui);
      await ui.menu(name);
      await ui.dialog(title);
    };
  const noteMenu: Action = async (ui) => {
    await ui.button('Note actions');
    await expect(ui.page.getByRole('menu'));
  };
  const details: Action = (ui) => ui.task('Send the November invoice');
  const drawer: Action = async (ui) => {
    await ui.button('Open navigation');
    await expect(ui.page.getByRole('button', { name: 'Workspace: Studio' }));
  };
  const settingsState = (topic: string, name: string, act: Action): State => {
    const title = topics.find(([key]) => key === topic)?.[1];
    if (!title) throw new Error('Unknown settings topic ' + topic);
    return {
      name: 'settings-' + name,
      path: settings(topic),
      ready: settingsHeading(title),
      act,
    };
  };

  return [
    ...taskTabs.map(([path]) => ({
      name: 'tasks-' + path.replace('assigned-to-', 'assigned-'),
      path: home + '/tasks/' + path,
      ready: taskRow,
      ...(path === 'today' ? { alignment: taskAlignment } : {}),
      ...(path === 'completed'
        ? {
            act: async (ui: Screen) => {
              await expect(
                ui.page.getByRole('button', { name: 'Add task', exact: true }),
                'hidden',
              );
            },
          }
        : {}),
    })),
    ...taskTabs.map(([path, title]) => ({
      name: 'tasks-empty-' + path.replace('assigned-to-', 'assigned-'),
      path: personal + '/tasks/' + path,
      ready: heading(title),
      ...(path === 'completed'
        ? {
            act: async (ui: Screen) => {
              const empty = ui.page.locator('[data-page-empty]');
              await expect(empty.getByText('Tasks you complete show here.'));
              await expect(
                empty.getByRole('button', { name: 'Load older completions' }),
              );
              await expect(
                ui.page.getByRole('button', { name: 'Add task', exact: true }),
                'hidden',
              );
            },
          }
        : {}),
    })),
    {
      name: 'tasks-today-composer',
      path: today,
      ready: taskRow,
      act: (ui) => ui.composer(),
      alignment: composerAlignment,
    },
    {
      name: 'tasks-composer-typing',
      path: today,
      ready: taskRow,
      act: async (ui) => {
        await ui.composer();
        await ui.page
          .locator('#task-title')
          .pressSequentially('Pay the parking fine fri 6pm p1');
        await expect(ui.page.locator('#task-line mark').first());
      },
    },
    {
      name: 'tasks-composer-phone-properties',
      path: today,
      phoneOnly: true,
      ready: taskRow,
      act: async (ui) => {
        await ui.composer();
        await ui.page.locator('#task-title').fill('Pay the fine fri 6pm p1');
        const line = ui.page.locator('#task-line');
        const assignee = line.getByRole('button', { name: /^Assignee,/ });
        const reminder = line.getByRole('button', {
          name: 'Reminder',
          exact: true,
        });
        await expect(
          line.getByRole('button', { name: 'Priority, P1', exact: true }),
        );
        const [person, bell] = await Promise.all([
          assignee.boundingBox(),
          reminder.boundingBox(),
        ]);
        assert.ok(
          person && bell && Math.abs(person.y - bell.y) <= 1,
          'Assignee and Reminder share a phone row.',
        );
      },
    },
    {
      name: 'tasks-composer-unmatched',
      path: today,
      ready: taskRow,
      act: async (ui) => {
        await ui.composer();
        await ui.page
          .locator('#task-title')
          .pressSequentially('Plan the release +Unknown');
      },
    },
    {
      name: 'tasks-composer-ambiguous',
      path: today,
      ready: taskRow,
      act: async (ui) => {
        await ui.composer();
        const title = ui.page.locator('#task-title');
        const choices = ui.page.getByRole('menu', { name: 'Choose a member' });
        const rows = choices.getByRole('menuitemradio');
        const source = 'Review the budget +Priya';
        await title.pressSequentially(source);
        await expect(
          choices.getByRole('menuitemradio', {
            name: 'Priya Shah',
            exact: true,
          }),
        );
        await expect(
          choices.getByRole('menuitemradio', {
            name: 'Priya Rao',
            exact: true,
          }),
        );
        await title.press('Enter');
        await expect(choices);
        await title.press('ArrowDown');
        assert.ok(
          await rows.first().evaluate((row) => row === document.activeElement),
        );
        await rows.first().press('Escape');
        await expect(choices, 'hidden');
        assert.equal(await title.inputValue(), source);
        assert.ok(
          await title.evaluate((field) => field === document.activeElement),
        );
        await title.press('Enter');
        await expect(choices);
        await title.press('ArrowDown');
        await rows.first().press('ArrowDown');
        assert.ok(
          await rows.last().evaluate((row) => row === document.activeElement),
        );
        await rows.last().press('ArrowUp');
        assert.ok(
          await rows.first().evaluate((row) => row === document.activeElement),
        );
        const name = await rows
          .first()
          .locator('[data-menu-label]')
          .innerText();
        await rows.first().press('Enter');
        await expect(choices, 'hidden');
        await expect(
          ui.page.getByRole('button', {
            name: 'Assignee, ' + name,
            exact: true,
          }),
        );
        const mark = ui.page
          .locator('#task-line mark')
          .filter({ hasText: /^\+Priya$/ });
        await expect(mark);
        await title.press('End');
        await title.pressSequentially(' tomorrow');
        await expect(mark);
        await title.press('Home');
        await title.pressSequentially('Please ');
        await expect(mark);
        await title.fill('');
        await title.fill(source);
        await expect(choices);
        await title.press('Escape');
        await expect(choices, 'hidden');
        assert.equal(await title.inputValue(), source);
        await title.press('Escape');
        await expect(title, 'hidden');
        await ui.composer();
        await title.fill(source);
        await expect(choices);
      },
    },
    {
      name: 'tasks-parser-failed',
      path: today,
      ready: taskRow,
      prepare: async (ui) => {
        await ui.page.route(/\/assets\/parse-[^/]+\.js$/, (route) =>
          route.abort(),
        );
      },
      act: async (ui) => {
        await ui.composer();
        await expect(
          ui.page.getByText(
            'Task input could not load. Open the editor again.',
            { exact: true },
          ),
        );
      },
    },
    ...[
      ['deadline', /^Deadline,/, /^Deadline$/],
      ['repeat', /^Repeat,/, /^Repeat$/],
      ['priority', /^Priority/, /^Priority$/],
      ['assignee', /^Assignee,/, /^Assignee$/],
    ].map(([name, trigger, title]) => {
      if (
        typeof name !== 'string' ||
        !(trigger instanceof RegExp) ||
        !(title instanceof RegExp)
      )
        throw new Error('Invalid task picker');
      return {
        name: 'tasks-composer-' + name,
        path: today,
        ready: taskRow,
        act: taskPicker(trigger, title),
        ...(name === 'deadline' ? { alignment: deadlineAlignment } : {}),
      };
    }),
    {
      name: 'tasks-composer-reminder',
      path: today,
      ready: taskRow,
      act: async (ui) => {
        await taskPicker(/^Reminder/, /^Add reminder$/)(ui);
        const picker = ui.page.getByRole('dialog', { name: 'Add reminder' });
        await expect(picker.getByRole('grid'));
        const time = picker.getByLabel('Time', { exact: true });
        await time.fill('13:30');
        assert.equal(await time.getAttribute('type'), 'text');
        assert.equal(await time.inputValue(), '13:30');
      },
    },
    {
      name: 'tasks-details-reminder-relative',
      path: today,
      ready: taskRow,
      act: async (ui) => {
        await details(ui);
        await ui.button('Add reminder');
        await expect(
          ui.page.getByRole('button', {
            name: 'Before the deadline',
            pressed: true,
          }),
        );
      },
    },
    {
      name: 'short-reminder-picker',
      path: today,
      ready: taskRow,
      desktopOnly: true,
      viewportHeight: 480,
      act: async (ui) => {
        await ui.composer();
        const fields = ui.page.locator('#task-line');
        await ui.button(/^Deadline,/, fields);
        const deadline = ui.page.getByRole('dialog', { name: 'Deadline' });
        await deadline.getByLabel('Time', { exact: true }).fill('09:00');
        await deadline
          .getByRole('button', { name: 'Done', exact: true })
          .click();
        await ui.button(/^Reminder/, fields);
        const picker = ui.page.getByRole('dialog', { name: 'Add reminder' });
        await picker
          .getByRole('button', { name: 'Custom', exact: true })
          .click();
        await ui.page.waitForFunction(() => {
          const body = document.querySelector('[data-picker-body]');
          return body && body.scrollHeight > body.clientHeight;
        });
      },
    },
    {
      name: 'tasks-composer-workspace',
      path: today,
      ready: taskRow,
      member: true,
      act: taskPicker(/^Workspace,/, /^Workspace$/),
    },
    {
      name: 'tasks-row-menu',
      pointerMenu: true,
      path: today,
      ready: taskRow,
      act: async (ui) => {
        const trigger = ui.page.getByRole('button', {
          name: 'Change order of Water the plants',
          exact: true,
        });
        if (!ui.phone)
          await ui.page
            .locator('[data-task-list-row]')
            .filter({ hasText: 'Water the plants' })
            .hover();
        await ui.activate(trigger);
        await expect(ui.page.getByRole('menu'));
      },
      alignment: taskAlignment,
    },
    {
      name: 'tasks-inbox-row-hover',
      path: home + '/tasks/inbox',
      ready: taskRow,
      desktopOnly: true,
      act: async (ui) => {
        await ui.page
          .locator('[data-task-list-row]')
          .filter({ hasText: 'Write the agenda' })
          .hover();
        await expect(
          ui.page.getByRole('button', {
            name: 'Change order of Write the agenda',
            exact: true,
          }),
        );
      },
    },
    {
      name: 'tasks-row-hover',
      path: today,
      ready: taskRow,
      desktopOnly: true,
      act: async (ui) => {
        await ui.page
          .locator('[data-task-list-row]')
          .filter({ hasText: 'Water the plants' })
          .hover();
      },
      alignment: taskAlignment,
    },
    {
      name: 'tasks-row-focus',
      path: today,
      ready: taskRow,
      keyboard: (page) => page.locator('[data-task-list-row]').nth(1),
      act: async (ui) => {
        await ui.page.locator('[data-task-list-row]').first().focus();
        await ui.page.keyboard.press('ArrowDown');
      },
    },
    { name: 'tasks-details', path: today, ready: taskRow, act: details },
    {
      name: 'tasks-details-actions',
      path: today,
      ready: taskRow,
      act: async (ui) => {
        await details(ui);
        await ui.button('Task actions');
        await expect(ui.page.getByRole('menu'));
      },
    },
    {
      name: 'tasks-details-edit',
      path: today,
      ready: taskRow,
      act: async (ui) => {
        await details(ui);
        await ui.button(/^Edit task name,/);
        const field = ui.page.getByRole('textbox', {
          name: 'Task name',
          exact: true,
        });
        await field.fill('Send the November invoice to Acme');
        await expect(field);
      },
    },
    {
      name: 'tasks-details-description-edit',
      path: today,
      ready: taskRow,
      act: async (ui) => {
        await details(ui);
        await ui.button('Edit description');
        const field = ui.page.getByRole('textbox', {
          name: 'Description',
          exact: true,
        });
        await field.fill(
          'Check the total and send the invoice to the finance team.',
        );
        await expect(field);
      },
    },
    {
      name: 'tasks-details-recurring',
      path: upcoming,
      ready: taskRow,
      act: (ui) => ui.task('Review the budget'),
    },
    {
      name: 'tasks-details-completed',
      path: home + '/tasks/completed',
      ready: taskRow,
      act: (ui) => ui.task('File the receipts'),
    },
    {
      name: 'tasks-added-notice',
      path: upcoming,
      ready: taskRow,
      draft: true,
      act: async (ui) => {
        await ui.composer();
        await ui.page
          .locator('#task-title')
          .pressSequentially('Audit example without a date');
        await ui.page.locator('#task-title').press('Enter');
        await expect(ui.page.locator('#task-add-notice'));
      },
    },
    { name: 'notes-all', path: home, ready: notesReady },
    { name: 'notes-empty', path: personal, ready: notesReady },
    {
      name: 'note-plan',
      path: plan,
      ready: noteReady,
      act: async (ui) => {
        await expect(
          ui.page
            .locator('.cm-content')
            .getByRole('link', { name: 'Meeting notes', exact: true }),
        );
      },
      alignment: noteAlignment,
    },
    { name: 'note-meeting', path: meeting, ready: noteReady },
    { name: 'note-long', path: long, ready: noteReady },
    {
      name: 'note-more-menu',
      path: plan,
      ready: noteReady,
      act: noteMenu,
      pointerMenu: true,
    },
    {
      name: 'note-slash',
      path: home,
      ready: notesReady,
      draft: true,
      act: async (ui) => {
        if (ui.phone) await drawer(ui);
        await ui.button('New note');
        const editor = ui.page.locator('.cm-content[contenteditable="true"]');
        await ui.activate(editor);
        await editor.pressSequentially('/');
        const option = ui.page
          .locator('.cm-tooltip-autocomplete [role=option]')
          .first();
        if (!(await option.isVisible()))
          await ui.page.keyboard.press('Control+Space');
        await expect(option);
      },
    },
    {
      name: 'note-image-viewer',
      path: fixture.picture,
      ready: noteReady,
      act: async (ui) => {
        await ui.button(/Open image/);
        const image = ui.page.getByRole('dialog').getByRole('img');
        await expect(image);
        await image.evaluate(async (element) => {
          if (element instanceof HTMLImageElement) await element.decode();
        });
      },
    },
    {
      name: 'note-publish',
      path: plan,
      ready: noteReady,
      act: noteAction('Publish', 'Publish this note'),
    },
    {
      name: 'note-move-folder',
      path: plan,
      ready: noteReady,
      act: noteAction('Move', 'Move to folder'),
    },
    {
      name: 'note-history',
      path: plan + '/history',
      ready: heading('Version history'),
    },
    { name: 'note-review', path: plan + '/review', ready: selector('main h1') },
    {
      name: 'notes-new-folder',
      path: home,
      ready: notesReady,
      act: async (ui) => {
        if (ui.phone) {
          await drawer(ui);
        }
        await ui.button('New folder');
        await ui.dialog('New folder');
      },
    },
    {
      name: 'notes-from-template',
      path: home,
      ready: notesReady,
      act: async (ui) => {
        if (ui.phone) {
          await drawer(ui);
        }
        await ui.button('New note from template');
        await ui.dialog('New note from template');
      },
    },
    {
      name: 'notes-sort-menu',
      path: home,
      ready: notesReady,
      act: async (ui) => {
        if (ui.phone) await drawer(ui);
        const sort = ui.page.getByRole('button', {
          name: 'Sort notes',
          exact: true,
        });
        if (await sort.isVisible()) await ui.activate(sort);
        else {
          await ui.button('More drawer actions');
          await ui.menu('Sort notes');
        }
        await expect(ui.page.getByRole('menu', { name: 'Sort notes' }));
      },
    },
    {
      name: 'notes-folder-tree',
      path: home,
      ready: notesReady,
      act: async (ui) => {
        if (ui.phone) await drawer(ui);
        await expect(ui.page.getByText('Projects', { exact: true }).first());
      },
    },
    {
      name: 'notes-new',
      path: home,
      ready: notesReady,
      draft: true,
      act: async (ui) => {
        if (ui.phone) await drawer(ui);
        await ui.button('New note');
        await expect(ui.page.locator('.cm-content'));
      },
    },
    {
      name: 'published',
      path: home + '/published',
      ready: selector('main h1'),
    },
    { name: 'trash', path: home + '/trash', ready: selector('main h1') },
    {
      name: 'attention',
      path: home + '/attention',
      ready: selector('main h1'),
    },
    {
      name: 'accounts',
      path: home + '/accounts',
      ready: selector('main h1, [role="dialog"] h2'),
    },
    {
      name: 'shell-workspace-menu',
      pointerMenu: true,
      menuCommands: [
        'Members and invites',
        'Rename workspace',
        'New workspace',
        'Leave workspace',
      ],
      path: today,
      ready: taskRow,
      act: (ui) => ui.workspaceMenu(),
    },
    {
      name: 'shell-account-menu',
      pointerMenu: true,
      path: today,
      ready: taskRow,
      act: (ui) => ui.accountMenu(),
    },
    {
      name: 'shell-search',
      path: today,
      ready: taskRow,
      act: async (ui) => {
        await ui.button('Search');
        await expect(ui.page.getByRole('dialog'));
      },
    },
    {
      name: 'shell-command-palette',
      path: today,
      ready: taskRow,
      act: async (ui) => {
        await ui.page.keyboard.press('Control+p');
        await expect(ui.page.getByRole('dialog'));
      },
    },
    {
      name: 'shell-shortcuts',
      path: today,
      ready: taskRow,
      act: async (ui) => {
        await ui.accountMenu();
        await ui.menu('Keyboard shortcuts');
        await ui.dialog('Keyboard shortcuts');
      },
    },
    {
      name: 'shell-sign-out',
      path: home,
      ready: notesReady,
      draft: true,
      prepare: async (ui) => {
        await ui.page.route('**/api/auth/sign-out', (route) => route.abort());
      },
      act: async (ui) => {
        if (ui.phone) await drawer(ui);
        await ui.button('New note');
        await expect(ui.page.locator('.cm-content'));
        await ui.accountMenu();
        await ui.menu('Sign out');
        await ui.dialog('Sign out?');
      },
    },
    {
      name: 'shell-new-workspace',
      path: today,
      ready: taskRow,
      act: async (ui) => {
        await ui.workspaceMenu();
        await ui.menu('New workspace');
        await ui.dialog('New workspace');
      },
    },
    {
      name: 'shell-rename-workspace',
      path: today,
      ready: taskRow,
      act: async (ui) => {
        await ui.workspaceMenu();
        await ui.menu('Rename workspace');
        await ui.dialog('Rename workspace');
      },
    },
    {
      name: 'shell-leave-workspace',
      path: today,
      member: true,
      ready: taskRow,
      act: async (ui) => {
        if (ui.phone) await drawer(ui);
        await ui.button('Workspace: Studio');
        await ui.menu('Leave workspace');
        await ui.dialog('Leave workspace');
      },
    },
    {
      name: 'shell-storage-notice',
      path: plan,
      ready: (page) =>
        page.getByText(
          'This browser can remove offline data when the device needs space.',
          { exact: false },
        ),
    },
    {
      name: 'shell-collapsed-sidebar',
      path: today,
      ready: taskRow,
      desktopOnly: true,
      act: async (ui) => {
        await ui.page.keyboard.press('Control+\\');
        await expect(
          ui.page.getByRole('button', { name: 'Workspace: Studio' }),
          'hidden',
        );
      },
    },
    {
      name: 'phone-drawer-tasks',
      path: today,
      ready: taskRow,
      phoneOnly: true,
      act: drawer,
    },
    {
      name: 'phone-drawer-notes',
      path: home,
      ready: notesReady,
      phoneOnly: true,
      act: drawer,
    },
    {
      name: 'phone-workspace-menu',
      pointerMenu: true,
      menuCommands: [
        'Members and invites',
        'Rename workspace',
        'New workspace',
        'Leave workspace',
      ],
      path: today,
      ready: taskRow,
      phoneOnly: true,
      act: (ui) => ui.workspaceMenu(),
    },
    {
      name: 'phone-workspace-menu-keyboard',
      path: today,
      ready: taskRow,
      phoneOnly: true,
      act: async (ui) => {
        await ui.workspaceMenu();
        const picker = ui.page.getByRole('dialog', {
          name: 'Workspace: Studio',
        });
        const choices = picker.getByRole('menuitemradio');
        const actions = picker
          .getByRole('menu', { name: 'Workspace: Studio actions' })
          .getByRole('menuitem');
        await choices.first().focus();
        await ui.page.keyboard.press('End');
        await expect(actions.last().and(ui.page.locator(':focus')));
        await ui.page.keyboard.press('ArrowDown');
        await expect(choices.first().and(ui.page.locator(':focus')));
        await ui.page.keyboard.press('ArrowUp');
        await expect(actions.last().and(ui.page.locator(':focus')));
        await ui.page.keyboard.press('Home');
        await expect(choices.first().and(ui.page.locator(':focus')));
      },
    },
    ...topics.map(([topic, title]) => ({
      name: 'settings-' + topic,
      path: settings(topic),
      ready: settingsHeading(title),
      ...(topic === 'account'
        ? {
            alignment: [
              {
                scope: 'section[aria-label="Profile"]',
                reference: '[data-setting-control] > .text-value',
                targets: '[data-setting-control] > span[title]',
                edge: 'right' as const,
              },
            ],
          }
        : {}),
    })),
    settingsState('notifications', 'add-channel', async (ui) => {
      await settingsAction('Add channel', 'Add channel')(ui);
      if (ui.phone)
        await expect(
          ui.page.getByText('Choose where to get task reminders.', {
            exact: true,
          }),
        );
    }),
    settingsState('notifications', 'ntfy-setup', async (ui) => {
      await ui.button('Add channel');
      await ui.button('Add ntfy');
      await expect(ui.page.getByLabel('Server'));
    }),
    settingsState(
      'members',
      'invite',
      settingsAction('Invite people', 'Invite people to Studio'),
    ),
    settingsState('account', 'edit-name', async (ui) => {
      if (ui.phone)
        await ui.activate(
          ui.page.getByText('Alex Morgan', { exact: true }).last(),
        );
      else await ui.button('Edit name');
      await expect(ui.page.getByLabel('Name', { exact: true }));
    }),
    settingsState(
      'account',
      'remove-account',
      settingsAction(/^Delete account/, /Delete your account/),
    ),
    settingsState(
      'api-keys-apps',
      'create-api-key',
      settingsAction('Create API key', 'Create API key'),
    ),
    settingsState(
      'api-keys-apps',
      'revoke-api-key',
      settingsAction('Revoke Audit program', 'Revoke API key?'),
    ),
    settingsState(
      'notifications',
      'channel-actions',
      settingsAction('Settings for ntfy: Desk', 'ntfy: Desk'),
    ),
    settingsState('notifications', 'edit-ntfy', async (ui) => {
      await ui.button('Settings for ntfy: Desk');
      await ui.button('Edit ntfy channel');
      await expect(ui.page.getByLabel('Topic'));
    }),
    settingsState(
      'accounts',
      'admin-invitation',
      settingsAction('Invite a person', 'Invite a person'),
    ),
    settingsState('daily-notes', 'daily-template', async (ui) => {
      await ui.activate(
        ui.page
          .getByRole('button', { name: /^(?:Choose )?Template(?:,|$)/ })
          .last(),
      );
      await expect(ui.page.getByLabel('Search templates'));
    }),
    ...[
      ['login', '/login', /^Sign in$/],
      ['verify', '/verify', /./],
      ['reset-password', '/reset-password', 'Choose a new password'],
      ['invitation', fixture.invitation, 'Make your account'],
      ['join-workspace', fixture.join, /Join|invitation/],
      ['oauth-sign-in', fixture.oauth, 'Sign in'],
      ['reader', fixture.reader, /Product/],
    ].map(([name, path, title]) => {
      if (
        typeof name !== 'string' ||
        typeof path !== 'string' ||
        title === undefined
      )
        throw new Error('Invalid public state');
      return {
        name: 'public-' + name,
        path,
        ready: heading(title),
        public: true,
      };
    }),
    ...(
      [
        ['signup', 'openRegistration', 'Account registration'],
        ['forgot-password', 'passwordReset', 'Password reset'],
      ] as const
    ).flatMap(([name, flag, feature]) =>
      [true, false].map((enabled): State => {
        const message = `${feature} is off on this installation.`;
        return {
          name: 'public-' + name + (enabled ? '' : '-off'),
          path: '/' + name,
          ready: (page) =>
            enabled
              ? page.getByLabel('Email address', { exact: true })
              : page.getByText(message, { exact: true }),
          public: true,
          prepare: async (ui) => {
            await ui.page.route('**/api/setup', (route) =>
              route.fulfill({
                json: {
                  initialized: true,
                  openRegistration: false,
                  passwordReset: false,
                  newAccountTrialSeconds: null,
                  legalDocuments: null,
                  [flag]: enabled,
                },
              }),
            );
          },
          ...(!enabled && {
            act: async (ui) => {
              assert.equal(await ui.page.locator('form').count(), 0);
              const back = ui.page.getByRole('link', {
                name: 'Back to sign in',
              });
              assert.equal(await back.getAttribute('href'), '/login');
            },
          }),
        };
      }),
    ),
    {
      name: 'public-portal',
      path: '/portal',
      ready: heading('Sign in'),
      public: true,
    },
    {
      name: 'public-oauth-consent',
      path: fixture.oauth,
      ready: (page) => page.getByText('Audit client', { exact: true }).first(),
    },
  ];
}
