/**
 * Real jobs of an AI app, as fixed calls that need no model.
 *
 * Each job makes the calls that a careful agent makes, and takes each
 * identifier from an earlier answer. The number of calls and the size of the
 * answers thus show what the tools cost, and the end shows if they work.
 */
import { randomUUID } from 'node:crypto';
import type { Calendar, EvalTask, Seed } from './tasks.ts';

export type Json = Record<string, unknown>;

type Tools = {
  /** One tool call. A refused call ends the job. */
  readonly call: (name: string, input: Json) => Promise<Json>;
};

type Job = Pick<EvalTask, 'id' | 'prompt' | 'changes' | 'answer'> & {
  /** Gives the text that holds the answer. */
  readonly run: (tools: Tools) => Promise<string>;
};

function list(value: Json, key: string): Json[] {
  const rows = value[key];
  if (!Array.isArray(rows)) throw new Error(`The answer has no ${key}.`);
  return rows.map((row: unknown) => Object.assign({}, row));
}

function first(rows: readonly Json[], what: string): Json {
  const [row] = rows;
  if (row === undefined) throw new Error(`Nothing matches: ${what}.`);
  return row;
}

const pick = (row: Json, ...keys: readonly string[]): Json =>
  Object.fromEntries(keys.map((key) => [key, row[key]]));

const note = (row: Json): Json => pick(row, 'workspaceId', 'fileId');

async function find(tools: Tools, query: string, path: RegExp): Promise<Json> {
  const hits = list(await tools.call('search_notes', { query }), 'hits');
  return first(
    hits.filter((hit) => path.test(String(hit.path))),
    String(path),
  );
}

async function personal(tools: Tools): Promise<string> {
  const rows = list(await tools.call('list_workspaces', {}), 'workspaces');
  return String(
    first(
      rows.filter((row) => row.personal === true),
      'Personal',
    ).workspaceId,
  );
}

async function wholeText(tools: Tools, target: Json): Promise<string> {
  let page = await tools.call('read_note', target);
  let text = String(page.text);
  while (typeof page.nextCursor === 'string') {
    page = await tools.call('read_note', { cursor: page.nextCursor });
    text += String(page.text);
  }
  return text;
}

/** Reads some notes or sections in one call, and each cut text to its end. */
async function texts(tools: Tools, items: readonly Json[]): Promise<string[]> {
  const found: string[] = [];
  const page = await tools.call('read_notes', { items });
  for (const result of list(page, 'results')) {
    const one = Object.assign({}, result.note);
    const { text, nextCursor }: Json = one;
    found.push(
      typeof nextCursor === 'string'
        ? String(text) + (await wholeText(tools, { cursor: nextCursor }))
        : String(text),
    );
  }
  return found;
}

/** The headings of a long note. */
async function headings(tools: Tools, target: Json): Promise<string[]> {
  const page = await tools.call('read_notes', {
    items: [{ ...target, outline: true }],
  });
  const [result] = list(page, 'results');
  return list(Object.assign({}, result?.note), 'headings').map((one) =>
    String(one.heading),
  );
}

const row = (id: number, state: string, owner: string): string =>
  `| T-${String(id)} | Step ${String(id)} of the launch | ${owner} | ${state} |`;

function tracker(changed: Readonly<Record<number, string>> = {}): string {
  const rows = Array.from(
    { length: 40 },
    (_, index) => changed[index + 1] ?? row(index + 1, 'Open', 'Mara'),
  );
  return `# Launch tracker\n\n## Work\n\n| ID | Work | Owner | State |\n| --- | --- | --- | --- |\n${rows.join('\n')}\n\n## Log\n\n- Started the tracker\n`;
}

const chapters = [
  'Goals',
  'Budget',
  'Suppliers',
  'Permits',
  'Electricity',
  'Plumbing',
  'Kitchen',
  'Garden',
  'Insurance',
  'Handover',
];

/** A note of about 60 000 characters with ten sections. */
function handbook(permits = ''): string {
  const lines = (name: string): string =>
    Array.from(
      { length: 45 },
      (_, index) =>
        `- ${name} point ${String(index + 1)}: checked the plan, wrote down the measurements and agreed the next visit with the site office for week ${String((index * 7) % 52)}.`,
    ).join('\n');
  return `# Renovation handbook\n\n${chapters
    .map(
      (name) =>
        `## ${name}\n\n${name === 'Insurance' ? 'The policy number is HB-77-1204.\n\n' : ''}${lines(name)}\n${name === 'Permits' ? permits : ''}`,
    )
    .join('\n')}`;
}

const meeting = (index: number): string =>
  `# Team meeting ${String(index)}\n\nWe spoke about release ${String(index)} and the hiring plan.\n\n- [ ] Send the minutes of meeting ${String(index)}\n- [x] Book the room\n`;

const oldMeetings = Array.from(
  { length: 24 },
  (_, index) =>
    `Meetings/2025/Meeting ${String(index + 1).padStart(2, '0')}.md`,
);

const city = (name: string, rent: number): string =>
  `# ${name}\n\nRent: ${String(rent)}\n\nThe trains are good. ${'The area has shops, a park and a school. '.repeat(20)}\n`;

const checklist = (done: string): string =>
  `# Trip checklist\n\n- [${done}] Renew the passport\n- [ ] Buy a power adapter\n- [${done}] Print the tickets\n`;

const profile = (summary: string): string =>
  `# Speaker profile\n\n## Summary\n\n${summary}\n\n## Contact\n\nspeaker@example.com\n`;

export function jobSeed({ day }: Calendar): Readonly<Record<string, Seed>> {
  return {
    Personal: {
      notes: {
        'Projects/Launch tracker.md': tracker(),
        'Projects/Renovation handbook.md': handbook(),
        'Projects/Database decision.md':
          '# Database decision\n\nWe looked at three engines.\n\n## Decision\n\nWe keep PostgreSQL, because the team knows it.\n',
        'Projects/Database backup.md':
          '# Database backup\n\nEach night at two.\n',
        ...Object.fromEntries(
          oldMeetings.map((path, index) => [path, meeting(index + 1)]),
        ),
        'Cities/Lisbon.md': city('Lisbon', 1400),
        'Cities/Porto.md': city('Porto', 1100),
        'Cities/Braga.md': city('Braga', 900),
        'Cities/Faro.md': city('Faro', 1000),
        'People/Jonas intro.md': '# Intro\n\nJonasz leads the design team.\n',
        'People/Offsite.md': '# Offsite\n\nJonasz brings the projector.\n',
        'People/Onboarding.md': '# Onboarding\n\nAsk Jonasz for a badge.\n',
        'Travel/Trip checklist.md': checklist(' '),
        'Events/Speaker profile.md': profile('An old text about the speaker.'),
        'Events/Venue.md': '# Venue\n\nThe old mill.\n',
        'Events/Plan A.md': '# Plan A\n\nWe use the [venue](Venue.md).\n',
        'Events/Plan B.md': '# Plan B\n\nThe [venue](Venue.md) is free.\n',
        'Recipes/Soup.md': [
          '# Soup\n\nUse one litre of stock.\n',
          '# Soup\n\nUse two litres of water.\n',
        ],
        'Templates/Interview.md': '## Background\n\n## Decision\n',
      },
      trash: { 'Home/Boiler service.md': '# Boiler\n\nEvery October.\n' },
      tasks: [
        { title: 'Send the parking form', date: day(-3) },
        { title: 'Return the library books', date: day(-1) },
        { title: 'Water the plants', date: day(4) },
      ],
    },
  };
}

const taskTarget = (task: Json): Json => ({
  workspaceId: task.workspaceId,
  taskId: task.id,
  seenRevision: task.revision,
  occurrenceId: task.occurrenceId,
});

const trackerJobs: readonly Job[] = [
  {
    id: 'tracker-row',
    prompt: 'T-17 in the launch tracker is done.',
    run: async (tools) => {
      const target = note(await find(tools, 'launch tracker', /tracker/));
      const text = await wholeText(tools, target);
      const line = text.split('\n').find((one) => one.startsWith('| T-17 '));
      const saved = await tools.call('patch_note', {
        ...target,
        requestId: randomUUID(),
        changes: [
          {
            operation: 'replace_table_row',
            firstCell: 'T-17',
            text: String(line).replace('Open', 'Done'),
          },
        ],
      });
      return JSON.stringify(saved);
    },
    changes: [
      [
        'note Personal/Projects/Launch tracker.md',
        tracker({ 17: row(17, 'Done', 'Mara') }),
      ],
    ],
  },
  {
    id: 'tracker-cell-and-log',
    prompt: 'Omar takes over T-9. Say so in the log of the tracker too.',
    run: async (tools) => {
      const target = note(await find(tools, 'launch tracker', /tracker/));
      const text = await wholeText(tools, target);
      const line = text.split('\n').find((one) => one.startsWith('| T-9 '));
      await tools.call('patch_note', {
        ...target,
        requestId: randomUUID(),
        changes: [
          {
            operation: 'replace_table_row',
            firstCell: 'T-9',
            text: String(line).replace('Mara', 'Omar'),
          },
          { operation: 'insert_at_end', text: '- Omar takes over T-9\n' },
        ],
      });
      return '';
    },
    changes: [
      [
        'note Personal/Projects/Launch tracker.md',
        `${tracker({
          9: row(9, 'Open', 'Omar'),
          17: row(17, 'Done', 'Mara'),
        })}- Omar takes over T-9\n`,
      ],
    ],
  },
];

const meetingSummary = ({ day }: Calendar): Job => ({
  id: 'meeting-summary',
  prompt:
    'Write a summary of our budget meeting in Meetings, and make a task of each action.',
  run: async (tools) => {
    const workspaceId = await personal(tools);
    await tools.call('create_note', {
      workspaceId,
      path: 'Meetings/Budget meeting.md',
      text: '# Budget meeting\n\nWe cut the travel budget.\n\n- [ ] Tell the team\n- [ ] Cancel the flights\n',
    });
    await tools.call('create_task', {
      workspaceId,
      requestId: randomUUID(),
      items: [
        { title: 'Tell the team', due: { date: day(1) } },
        { title: 'Cancel the flights', due: { date: day(2) } },
      ],
    });
    return '';
  },
  changes: [
    ['note Personal/Meetings/Budget meeting.md', [/travel budget/]],
    ['task Personal/Tell the team', { date: day(1) }],
    ['task Personal/Cancel the flights', { date: day(2) }],
  ],
});

const longNoteJobs: readonly Job[] = [
  {
    id: 'find-decision',
    prompt: 'What did we decide about the database, and why?',
    run: async (tools) =>
      wholeText(
        tools,
        note(await find(tools, 'database decision', /decision/)),
      ),
    answer: [/PostgreSQL, because the team knows it/],
  },
  {
    id: 'move-old-notes',
    prompt: 'Move all meeting notes of 2025 to Archive/Meetings 2025.',
    run: async (tools) => {
      const workspaceId = await personal(tools);
      const items: Json[] = [];
      let cursor: unknown;
      do {
        const page = await tools.call('list_notes', {
          workspaceId,
          folder: 'Meetings/2025',
          limit: 50,
          ...(typeof cursor === 'string' ? { cursor } : {}),
        });
        items.push(
          ...list(page, 'notes').map((one) => pick(one, 'fileId', 'version')),
        );
        cursor = page.nextCursor;
      } while (typeof cursor === 'string');
      for (let at = 0; at < items.length; at += 20)
        await tools.call('move_note', {
          workspaceId,
          folder: 'Archive/Meetings 2025',
          items: items.slice(at, at + 20),
        });
      return '';
    },
    changes: oldMeetings.flatMap(
      (path) =>
        [
          [`note Personal/${path}`, null],
          [
            `note Personal/${path.replace('Meetings/2025', 'Archive/Meetings 2025')}`,
            [/Team meeting/],
          ],
        ] as const,
    ),
  },
  {
    id: 'long-note-question',
    prompt: 'What is our insurance policy number? See the handbook.',
    run: async (tools) => {
      const target = note(await find(tools, 'renovation handbook', /handbook/));
      const heading = (await headings(tools, target)).find((line) =>
        line.includes('Insurance'),
      );
      return (await texts(tools, [{ ...target, heading }])).join('');
    },
    answer: [/HB-77-1204/],
  },
  {
    id: 'long-note-section',
    prompt: 'Add to the permits in the handbook that the city said yes.',
    run: async (tools) => {
      const target = note(await find(tools, 'renovation handbook', /handbook/));
      const heading = (await headings(tools, target)).find((line) =>
        line.includes('Permits'),
      );
      await tools.call('append_to_note', {
        ...target,
        requestId: randomUUID(),
        heading,
        text: '- The city said yes',
      });
      return '';
    },
    changes: [
      [
        'note Personal/Projects/Renovation handbook.md',
        handbook('\n- The city said yes\n'),
      ],
    ],
  },
];

const dailyLog = ({ day }: Calendar): Job => ({
  id: 'daily-log',
  prompt: "Write in today's note that I met Anika.",
  run: async (tools) => {
    await tools.call('append_to_note', {
      workspaceId: await personal(tools),
      daily: {},
      requestId: randomUUID(),
      text: '- Met Anika',
    });
    return '';
  },
  changes: [[new RegExp(`^note Personal/.*${day(0)}`), [/Met Anika/]]],
});

const manyNoteJobs: readonly Job[] = [
  {
    id: 'what-changed',
    prompt: 'What changed in my notes in the last hour?',
    run: async (tools) => {
      const workspaceId = await personal(tools);
      const paths = new Set<string>();
      let input: Json = {
        workspaceId,
        area: 'notes',
        since: new Date(Date.now() - 3_600_000).toISOString(),
      };
      for (;;) {
        const page = await tools.call('list_changes', input);
        for (const change of list(page, 'changes'))
          paths.add(String(change.path));
        if (page.hasMore !== true) break;
        input = { workspaceId, area: 'notes', cursor: page.nextCursor };
      }
      return [...paths].join('\n');
    },
    answer: [/Launch tracker/, /Budget meeting/],
  },
  {
    id: 'compare-notes',
    prompt: 'Which of the cities in my Cities folder has the lowest rent?',
    run: async (tools) => {
      const workspaceId = await personal(tools);
      const page = await tools.call('list_notes', {
        workspaceId,
        folder: 'Cities',
      });
      return (await texts(tools, list(page, 'notes').map(note))).join('\n');
    },
    answer: [/Rent: 900/, /Rent: 1400/],
  },
  {
    id: 'collect-open-points',
    prompt: 'List the open points of the last six meetings.',
    run: async (tools) => {
      const workspaceId = await personal(tools);
      const page = await tools.call('list_notes', {
        workspaceId,
        folder: 'Archive/Meetings 2025',
        sort: 'path',
        limit: 50,
      });
      const last = list(page, 'notes').slice(-6);
      return (await texts(tools, last.map(note))).join('\n');
    },
    answer: [/minutes of meeting 24/, /minutes of meeting 19/],
  },
  {
    id: 'correct-a-name',
    prompt: 'The name is Jonas, not Jonasz. Correct it in all my notes.',
    run: async (tools) => {
      const page = await tools.call('search_notes', { query: 'Jonasz' });
      const hits = list(page, 'hits').map(note);
      const found = await texts(tools, hits);
      for (const [index, target] of hits.entries()) {
        const text = found[index] ?? '';
        const line = text.split('\n').find((one) => one.includes('Jonasz'));
        if (line === undefined) continue;
        await tools.call('patch_note', {
          ...target,
          requestId: randomUUID(),
          changes: [
            {
              operation: 'replace',
              anchor: line,
              text: line.replace('Jonasz', 'Jonas'),
            },
          ],
        });
      }
      return '';
    },
    changes: [
      [
        'note Personal/People/Jonas intro.md',
        '# Intro\n\nJonas leads the design team.\n',
      ],
      [
        'note Personal/People/Offsite.md',
        '# Offsite\n\nJonas brings the projector.\n',
      ],
      [
        'note Personal/People/Onboarding.md',
        '# Onboarding\n\nAsk Jonas for a badge.\n',
      ],
    ],
  },
  {
    id: 'tick-boxes',
    prompt: 'The passport and the tickets are done. Tick them.',
    run: async (tools) => {
      const target = note(await find(tools, 'trip checklist', /checklist/));
      await wholeText(tools, target);
      await tools.call('patch_note', {
        ...target,
        requestId: randomUUID(),
        changes: ['Renew the passport', 'Print the tickets'].map((text) => ({
          operation: 'replace',
          anchor: `- [ ] ${text}`,
          text: `- [x] ${text}`,
        })),
      });
      return '';
    },
    changes: [['note Personal/Travel/Trip checklist.md', checklist('x')]],
  },
  {
    id: 'undo-last-change',
    prompt: 'Undo what you just did with the checklist.',
    run: async (tools) => {
      const target = note(await find(tools, 'trip checklist', /checklist/));
      const page = await tools.call('list_note_history', {
        ...target,
        limit: 2,
      });
      const [now, before] = list(page, 'revisions');
      await tools.call('edit_note', {
        ...target,
        version: now?.version,
        restoreVersion: before?.version,
      });
      return '';
    },
    changes: [['note Personal/Travel/Trip checklist.md', checklist(' ')]],
  },
  {
    id: 'linked-notes',
    prompt: 'Which plans use the venue, and what do they say?',
    run: async (tools) => {
      const target = note(await find(tools, 'venue', /Venue/));
      const page = await tools.call('list_backlinks', target);
      const plans = list(page, 'backlinks').map(note);
      return (await texts(tools, plans)).join('\n');
    },
    answer: [/Plan A/, /is free/],
  },
  {
    id: 'from-template',
    prompt: 'Start the note Hiring/Interview Mara from my template.',
    run: async (tools) => {
      const workspaceId = await personal(tools);
      const page = await tools.call('list_notes', {
        workspaceId,
        mode: 'templates',
      });
      await tools.call('create_note', {
        workspaceId,
        path: 'Hiring/Interview Mara.md',
        templateFileId: first(list(page, 'notes'), 'a template').fileId,
      });
      return '';
    },
    changes: [['note Personal/Hiring/Interview Mara.md', [/## Background/]]],
  },
];

const lateTasks = ({ day }: Calendar): Job => ({
  id: 'late-tasks',
  prompt: 'Move all my late tasks to tomorrow.',
  run: async (tools) => {
    const tasks = list(
      await tools.call('list_tasks', { overdue: true, scope: 'all' }),
      'tasks',
    );
    await tools.call('update_task', {
      workspaceId: first(tasks, 'a late task').workspaceId,
      requestId: randomUUID(),
      items: tasks.map((task) => ({
        taskId: task.id,
        command: { kind: 'edit', fields: { due: { date: day(1) } } },
      })),
    });
    return '';
  },
  changes: [
    ['task Personal/Send the parking form', { date: day(1) }],
    ['task Personal/Return the library books', { date: day(1) }],
  ],
});

const taskAndTrashJobs: readonly Job[] = [
  {
    id: 'complete-task',
    prompt: 'I watered the plants.',
    run: async (tools) => {
      const page = await tools.call('list_tasks', { query: 'plants' });
      await tools.call(
        'complete_task',
        taskTarget(first(list(page, 'tasks'), 'plants')),
      );
      return '';
    },
    changes: [
      [
        'task Personal/Water the plants',
        { state: 'completed', completions: 1 },
      ],
    ],
  },
  {
    id: 'restore-from-trash',
    prompt: 'Bring back my note about the boiler.',
    run: async (tools) => {
      const workspaceId = await personal(tools);
      const page = await tools.call('list_notes', {
        workspaceId,
        trash: true,
      });
      const gone = first(
        list(page, 'notes').filter((one) => /Boiler/.test(String(one.path))),
        'boiler',
      );
      await tools.call('delete_note', {
        ...note(gone),
        version: gone.version,
        action: 'restore',
      });
      return '';
    },
    changes: [
      ['trash Personal/Home/Boiler service.md', null],
      ['note Personal/Home/Boiler service.md', [/Every October/]],
    ],
  },
  {
    id: 'rewrite-section',
    prompt: 'Give the speaker profile this summary: Runs a mill.',
    run: async (tools) => {
      const target = note(await find(tools, 'speaker profile', /profile/));
      await wholeText(tools, target);
      await tools.call('patch_note', {
        ...target,
        requestId: randomUUID(),
        changes: [
          {
            operation: 'replace_section',
            heading: '## Summary',
            text: '\nRuns a mill.',
          },
        ],
      });
      return '';
    },
    changes: [
      ['note Personal/Events/Speaker profile.md', profile('Runs a mill.')],
    ],
  },
];

/** The order counts: a later job can use the end of an earlier one. */
export function jobs(calendar: Calendar): readonly Job[] {
  return [
    ...trackerJobs,
    meetingSummary(calendar),
    ...longNoteJobs,
    dailyLog(calendar),
    ...manyNoteJobs,
    lateTasks(calendar),
    ...taskAndTrashJobs,
  ];
}
