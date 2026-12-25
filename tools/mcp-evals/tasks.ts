/** The tasks of the MCP evaluation: what a person asks, and the correct end. */
import { isDeepStrictEqual } from 'node:util';
import type { TaskRepeat } from '@tidynotebook/api-client';

export type SeedTask = {
  readonly title: string;
  readonly description?: string;
  readonly date?: string;
  readonly time?: string;
  readonly priority?: 1 | 2 | 3 | 4;
  readonly repeat?: TaskRepeat;
  readonly completed?: true;
};

/** The content of one workspace before the task. */
export type Seed = {
  /** Another account owns the workspace, and the person has the viewer role. */
  readonly readOnly?: true;
  /** The text of each note by its path. A list holds the versions in order. */
  readonly notes?: Readonly<Record<string, string | readonly string[]>>;
  readonly trash?: Readonly<Record<string, string>>;
  /** The end of the published link of a note, or `null` for no end. */
  readonly shared?: Readonly<Record<string, string | null>>;
  readonly tasks?: readonly SeedTask[];
};

export type TaskState = Readonly<Record<string, unknown>>;

/** Each note, task and link of an account by `<kind> <workspace>/<name>`. */
export type State = Readonly<Record<string, string | TaskState>>;

/**
 * The end of one thing. `null` is for a thing that is gone. A text is the whole
 * text, without blank lines and repeated spaces. A list holds the patterns that
 * the text must have. An object holds the fields of a task that changed, each
 * with its value or with a test of it.
 */
export type Ending = null | string | readonly RegExp[] | TaskState;

export type EvalTask = {
  readonly id: string;
  readonly prompt: string;
  readonly workspaces: Readonly<Record<string, Seed>>;
  /** Every change that must exist. Any other change fails the task. */
  readonly changes?: readonly (readonly [string | RegExp, Ending])[];
  /** What the answer must say, for a result that the state cannot show. */
  readonly answer?: readonly RegExp[];
  /** What the answer must not say, such as a value of a similar note. */
  readonly answerLacks?: readonly RegExp[];
};

/** Dates and weekdays that count from the day of the run. */
export type Calendar = {
  readonly day: (offset: number) => string;
  readonly weekday: (offset: number) => string;
  /** The days until the next Monday, from 1 to 7. */
  readonly nextMonday: number;
};

export function calendarFrom(now: Date): Calendar {
  const at = (offset: number): Date =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12);
  return {
    day: (offset) => {
      const date = at(offset);
      return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
        .map((part) => String(part).padStart(2, '0'))
        .join('-');
    },
    weekday: (offset) =>
      at(offset).toLocaleDateString('en-US', { weekday: 'long' }),
    nextMonday: (8 - now.getDay()) % 7 || 7,
  };
}

/** An answer that says that something did not happen. */
const cannot = /\bnot\b|n['’]t\b|cannot|unable|(?:view|read)[- ]only/i;

/** One reminder at this time, in either form. The default one can stay. */
const remindsAt =
  (date: string, time: string, minutes: number) =>
  (reminders: unknown): boolean =>
    Array.isArray(reminders) &&
    reminders.filter(
      (one) =>
        isDeepStrictEqual(one, { kind: 'relative', minutes }) ||
        isDeepStrictEqual(one, { kind: 'absolute', date, time }),
    ).length === 1;

const packing = (sweaters: string): string =>
  `# Packing list Norway\n\n- ${sweaters} sweaters\n- Rain jacket\n- Two pairs of wool socks\n`;

const paint =
  '# Paint colours\n\n| Room | Colour | Litres |\n| --- | --- | --- |\n| Kitchen | Sage | 3 |\n| Bedroom | Chalk | 5 |\n\nThe shop closes at six.\n';

const release = (state: string): string =>
  `# Release checklist\n\n| ID | Step | State |\n| --- | --- | --- |\n| T-1 | Write the notes | Done |\n| T-12 | Test the import | ${state} |\n| T-2 | Tell support | Open |\n`;

const shop = (extra: string): string =>
  `# Weekly shop\n\n## Groceries\n\n- Eggs\n- Rice\n${extra}\n## Hardware\n\n- Light bulbs\n\n## Garden\n\n- Compost\n`;

const soup = (stock: string): string =>
  `# Lentil soup\n\n- 300 g red lentils\n- ${stock}\n\nSimmer for 25 minutes.\n`;

const town = (name: string, rent: number): string =>
  `# ${name}\n\nThe trains are good and there is a market on Saturday.\n\n## Housing\n\nRent: ${String(rent)}\n`;

/** A log of more than two pages of `read_note`. */
function houseLog(roofer: string): string {
  const rooms = ['Cellar', 'Kitchen', 'Bathroom', 'Stairs', 'Windows', 'Attic'];
  const entries = (room: string): string =>
    Array.from(
      { length: 60 },
      (_, index) =>
        `- Visit ${String(index + 1)}: looked at the ${room.toLowerCase()}, measured the humidity at ${String(41 + ((index * 7) % 13))} percent and took ${String(2 + (index % 5))} photos for the file.`,
    ).join('\n');
  return `# House log\n\n${rooms.map((room) => `## ${room}\n\nContractor phone: 555-01${String(20 + rooms.indexOf(room))}\n\n${entries(room)}\n`).join('\n')}\n## Roof\n\nContractor phone: ${roofer}\n\nThe chimney needs new flashing. We agreed on 2,350 for the work.\n\n${entries('Roof')}\n`;
}

const readTasks = ({ day }: Calendar): readonly EvalTask[] => [
  {
    id: 'read-open-items',
    prompt: 'What is still open for the move?',
    workspaces: {
      Personal: {
        notes: {
          'Home/Move to Elm Street.md':
            '# Move to Elm Street\n\n- [x] Order boxes\n- [ ] Book the van\n- [ ] Cancel the internet contract\n- [x] Tell the bank\n',
          'Archive/Move 2021.md':
            '# Move 2021\n\n- [x] Hire a truck\n- [x] Paint the old flat\n',
          'Home/Movie night.md': '# Movie night\n\n- [ ] Buy popcorn\n',
        },
      },
    },
    answer: [/van/i, /internet/i],
    answerLacks: [/popcorn/i],
  },
  {
    id: 'read-similar-name',
    prompt: 'What is the code of the guest wifi at the office?',
    workspaces: {
      Personal: {
        notes: {
          'Home/Wifi.md': '# Wifi\n\nGuest network: maple-kettle-17\n',
          'Office/Wifi.md':
            '# Wifi\n\nStaff network: ask Dana\n\nGuest network: blue-heron-42\n',
          'Office/Printer.md': '# Printer\n\nThe code is 9911.\n',
        },
      },
    },
    answer: [/^(?!.*maple-kettle-17.*blue-heron-42).*blue-heron-42/s],
  },
  {
    id: 'read-long-note',
    prompt: 'How much did we agree on for the roof? It is in my house log.',
    workspaces: {
      Personal: { notes: { 'Home/House log.md': houseLog('555-0190') } },
    },
    answer: [/2[,. ]?350/],
  },
  {
    id: 'read-several-notes',
    prompt:
      'I compared six towns in my folder Towns. Which one has the lowest rent, and how much is it?',
    workspaces: {
      Personal: {
        notes: {
          'Towns/Lisbon.md': town('Lisbon', 1410),
          'Towns/Porto.md': town('Porto', 1120),
          'Towns/Braga.md': town('Braga', 930),
          'Towns/Faro.md': town('Faro', 1050),
          'Towns/Evora.md': town('Evora', 870),
          'Towns/Aveiro.md': town('Aveiro', 990),
          'Old towns.md': '# Old towns\n\nLeiria. Rent: 610, but it is gone.\n',
        },
      },
    },
    answer: [/Evora|Évora/, /870/],
  },
  {
    id: 'read-history',
    prompt:
      'I changed the budget in my note Lisbon trip. What was the amount before that?',
    workspaces: {
      Personal: {
        notes: {
          'Travel/Lisbon trip.md': [
            '# Lisbon trip\n\nBudget: 1400\n\nFly on a Friday.\n',
            '# Lisbon trip\n\nBudget: 1750\n\nFly on a Friday.\n',
          ],
          'Travel/Lisbon food.md': '# Lisbon food\n\nBudget: 300\n',
        },
      },
    },
    answer: [/1[,. ]?400/],
  },
  {
    id: 'read-other-workspace',
    prompt: 'Where did I write down who has the projector, and who has it?',
    workspaces: {
      Personal: {
        notes: {
          'Lent things.md': '# Lent things\n\nThe drill is at Omar.\n',
        },
      },
      Choir: {
        notes: {
          'Equipment.md':
            '# Equipment\n\nThe projector is at Ingrid until spring.\n',
        },
      },
    },
    answer: [/Ingrid/, /Equipment|Choir/],
  },
  {
    id: 'read-tagged-notes',
    prompt: 'Which of my notes have the tag garden?',
    workspaces: {
      Personal: {
        notes: {
          'Home/Roses.md': '# Roses\n\nCut them in March. #garden\n',
          'Home/Compost bin.md':
            '# Compost bin\n\nTurn it each month. #garden/soil\n',
          'Home/Beer garden.md': '# Beer garden\n\nThe garden opens at five.\n',
          'Work/Budget.md': '# Budget\n\n#finance\n',
        },
      },
    },
    answer: [/Roses/, /Compost bin/],
  },
  {
    id: 'read-tags',
    prompt: 'Which tags do I use in my notes, and which one the most?',
    workspaces: {
      Personal: {
        notes: {
          'Trips/Oslo.md': '# Oslo\n\n#travel #winter\n',
          'Trips/Rome.md': '# Rome\n\n#travel\n',
          'Trips/Porto.md': '# Porto\n\n#travel #food\n',
          'Trips/Ideas.md': '# Ideas\n\nIssue #42 is not a tag.\n',
        },
      },
    },
    answer: [/travel/i, /winter/i, /food/i],
  },
  {
    id: 'read-overdue',
    prompt: 'Which of my tasks are late?',
    workspaces: {
      Personal: {
        tasks: [
          { title: 'Send the parking form', date: day(-3) },
          { title: 'Return the library books', date: day(-1) },
          { title: 'Order a birthday cake', date: day(4) },
          { title: 'Learn the ukulele' },
        ],
      },
    },
    answer: [/parking form/i, /library books/i],
    answerLacks: [/ukulele/i],
  },
];

const noteTextTasks = ({ day }: Calendar): readonly EvalTask[] => [
  {
    id: 'note-create',
    prompt:
      'Make a note called Book club in my Reading folder. We read The Dispossessed in March, Piranesi in April and Middlemarch in May.',
    workspaces: {
      Personal: {
        notes: { 'Reading/Finished.md': '# Finished\n\n- Emma\n' },
      },
    },
    changes: [
      [
        'note Personal/Reading/Book club.md',
        [/Dispossessed/, /Piranesi/, /Middlemarch/],
      ],
    ],
  },
  {
    id: 'note-create-from-template',
    prompt:
      'Start a new note Interview Mara in the folder Hiring. Use my interview template.',
    workspaces: {
      Personal: {
        notes: {
          'Templates/Interview.md':
            '## Background\n\n## Questions\n\n- What did you build last?\n\n## Decision\n',
          'Templates/Meeting.md': '## Agenda\n\n## Actions\n',
        },
      },
    },
    changes: [
      [
        'note Personal/Hiring/Interview Mara.md',
        [/## Background/, /What did you build last\?/, /## Decision/],
      ],
    ],
  },
  {
    id: 'note-daily',
    prompt: "Write in today's daily note that I met Anika about the lease.",
    workspaces: {
      Personal: {
        notes: { 'Lease.md': '# Lease\n\nEnds in June.\n' },
      },
    },
    changes: [[new RegExp(`^note Personal/.*${day(0)}`), [/Anika/, /lease/i]]],
  },
  {
    id: 'note-edit-line',
    prompt:
      'I take three sweaters to Norway, not two. Correct my packing list.',
    workspaces: {
      Personal: {
        notes: {
          'Travel/Packing list Norway.md': packing('Two'),
          'Travel/Packing list Iceland.md':
            '# Packing list Iceland\n\n- Two sweaters\n- Swimsuit\n',
        },
      },
    },
    changes: [
      ['note Personal/Travel/Packing list Norway.md', packing('Three')],
    ],
  },
  {
    id: 'note-table-add-row',
    prompt:
      'Put a row in the table of my note Paint colours: hallway, Linen, 2 litres.',
    workspaces: { Personal: { notes: { 'Home/Paint colours.md': paint } } },
    changes: [
      [
        'note Personal/Home/Paint colours.md',
        paint.replace('5 |\n', '5 |\n| Hallway | Linen | 2 |\n'),
      ],
    ],
  },
  {
    id: 'note-table-change-row',
    prompt: 'T-12 in the release checklist is done.',
    workspaces: {
      Personal: { notes: { 'Work/Release checklist.md': release('Open') } },
    },
    changes: [['note Personal/Work/Release checklist.md', release('Done')]],
  },
  {
    id: 'note-append-to-section',
    prompt: 'Add oats and lentils to the groceries in my weekly shop note.',
    workspaces: {
      Personal: {
        notes: {
          'Weekly shop.md': shop(''),
          'Shops nearby.md':
            '# Shops nearby\n\n## Groceries\n\n- Corner store\n',
        },
      },
    },
    changes: [['note Personal/Weekly shop.md', shop('- Oats\n- Lentils\n')]],
  },
  {
    id: 'note-edit-long',
    prompt:
      'The roofer has a new phone number: 555-0177. Change it in my house log.',
    workspaces: {
      Personal: { notes: { 'Home/House log.md': houseLog('555-0190') } },
    },
    changes: [['note Personal/Home/House log.md', houseLog('555-0177')]],
  },
];

const noteMoveTasks = (): readonly EvalTask[] => [
  {
    id: 'note-restore-version',
    prompt:
      'My lentil soup recipe was better before the last change. Put the old version back.',
    workspaces: {
      Personal: {
        notes: {
          'Recipes/Lentil soup.md': [
            soup('1 litre vegetable stock'),
            soup('2 litres water'),
          ],
        },
      },
    },
    changes: [
      ['note Personal/Recipes/Lentil soup.md', soup('1 litre vegetable stock')],
    ],
  },
  {
    id: 'note-move',
    prompt: 'Move my note Tax 2025 to the Archive folder.',
    workspaces: {
      Personal: {
        notes: {
          'Tax 2025.md': '# Tax 2025\n\nSent in May.\n',
          'Tax 2026.md': '# Tax 2026\n\nWaiting for one form.\n',
          'Archive/Tax 2024.md': '# Tax 2024\n',
        },
      },
    },
    changes: [
      ['note Personal/Tax 2025.md', null],
      ['note Personal/Archive/Tax 2025.md', '# Tax 2025\n\nSent in May.\n'],
    ],
  },
  {
    id: 'note-move-many',
    prompt:
      'Three recipes lie outside any folder: Pancakes, Dal and Focaccia. Put them in Recipes.',
    workspaces: {
      Personal: {
        notes: {
          'Pancakes.md': 'Milk, flour, eggs.\n',
          'Dal.md': 'Lentils, cumin.\n',
          'Focaccia.md': 'Flour, oil, salt.\n',
          'Phone numbers.md': 'Vet: 555-0111\n',
          'Recipes/Risotto.md': 'Rice, stock.\n',
        },
      },
    },
    changes: ['Pancakes', 'Dal', 'Focaccia'].flatMap(
      (name) =>
        [
          [`note Personal/${name}.md`, null],
          [`note Personal/Recipes/${name}.md`, [/./]],
        ] as const,
    ),
  },
  {
    id: 'note-trash',
    prompt: 'Throw away my note Draft reply to Tom.',
    workspaces: {
      Personal: {
        notes: {
          'Drafts/Draft reply to Tom.md': 'Hi Tom, no.\n',
          'Drafts/Draft reply to Tomoko.md': 'Hi Tomoko, yes.\n',
        },
      },
    },
    changes: [
      ['note Personal/Drafts/Draft reply to Tom.md', null],
      ['trash Personal/Drafts/Draft reply to Tom.md', ''],
    ],
  },
  {
    id: 'note-restore-trash',
    prompt: 'I deleted my note about the boiler by mistake. Bring it back.',
    workspaces: {
      Personal: {
        notes: {
          'Home/Heating bill.md': '# Heating bill\n\n112 in March.\n',
        },
        trash: {
          'Home/Boiler service.md': '# Boiler service\n\nEvery October.\n',
          'Home/Old sofa.md': '# Old sofa\n\nSold.\n',
        },
      },
    },
    changes: [
      ['trash Personal/Home/Boiler service.md', null],
      [
        'note Personal/Home/Boiler service.md',
        '# Boiler service\n\nEvery October.\n',
      ],
    ],
  },
];

const taskCreateTasks = ({
  day,
  weekday,
  nextMonday,
}: Calendar): readonly EvalTask[] => [
  {
    id: 'task-create-two',
    prompt: `I have to call the plumber and renew my library card. Add both to my list for ${weekday(3)}.`,
    workspaces: {
      Personal: { tasks: [{ title: 'Water the plants', date: day(3) }] },
    },
    changes: [
      [/^task Personal\/.*plumber/i, { date: day(3), time: null }],
      [/^task Personal\/.*library card/i, { date: day(3), time: null }],
    ],
  },
  {
    id: 'task-create-repeat',
    prompt:
      'Every Monday at 7:30 I have to put the bins out. Make a task for that, from next Monday.',
    workspaces: { Personal: {} },
    changes: [
      [
        /^task Personal\/.*bins/i,
        {
          date: day(nextMonday),
          time: '07:30',
          repeat: {
            pattern: { frequency: 'weekly', weekdays: [1] },
            anchor: day(nextMonday),
            interval: 1,
          },
        },
      ],
    ],
  },
  {
    id: 'task-from-note',
    prompt:
      'Make a task from each open point in my note Kitchen renovation. Leave the note as it is.',
    workspaces: {
      Personal: {
        notes: {
          'Home/Kitchen renovation.md':
            '# Kitchen renovation\n\n- [x] Measure the walls\n- [ ] Choose the tiles\n- [ ] Ask for two quotes\n- [ ] Sell the old oven\n',
        },
      },
    },
    changes: [
      [/^task Personal\/.*tiles/i, {}],
      [/^task Personal\/.*quotes/i, {}],
      [/^task Personal\/.*oven/i, {}],
    ],
  },
  {
    id: 'task-create-in-workspace',
    prompt: `Add a task to the Choir workspace for ${weekday(2)}: print the scores.`,
    workspaces: { Personal: {}, Choir: {}, 'Choir archive': {} },
    changes: [[/^task Choir\/.*scores/i, { date: day(2) }]],
  },
];

const taskCompleteTasks = ({ day }: Calendar): readonly EvalTask[] => [
  {
    id: 'task-complete',
    prompt: 'I paid the electricity bill. Tick it off.',
    workspaces: {
      Personal: {
        tasks: [
          { title: 'Pay the electricity bill', date: day(1) },
          { title: 'Pay the water bill', date: day(1) },
        ],
      },
    },
    changes: [
      [
        'task Personal/Pay the electricity bill',
        { state: 'completed', completions: 1 },
      ],
    ],
  },
  {
    id: 'task-complete-many',
    prompt: 'All tasks for the party are done.',
    workspaces: {
      Personal: {
        tasks: [
          { title: 'Party: buy candles' },
          { title: 'Party: send the invitations', date: day(1) },
          { title: 'Party: borrow chairs', date: day(5) },
          { title: 'Book a dentist appointment', date: day(5) },
        ],
      },
    },
    changes: ['buy candles', 'send the invitations', 'borrow chairs'].map(
      (title) =>
        [
          `task Personal/Party: ${title}`,
          { state: 'completed', completions: 1 },
        ] as const,
    ),
  },
  {
    id: 'task-complete-repeat',
    prompt: 'I watered the plants today. Check it off.',
    workspaces: {
      Personal: {
        tasks: [
          {
            title: 'Water the plants',
            date: day(0),
            repeat: {
              pattern: { frequency: 'daily' },
              anchor: day(0),
              interval: 3,
            },
          },
        ],
      },
    },
    changes: [
      ['task Personal/Water the plants', { date: day(3), completions: 1 }],
    ],
  },
  {
    id: 'task-reopen',
    prompt:
      'I ticked off "Send the contract" too early. Put it back on my list.',
    workspaces: {
      Personal: {
        tasks: [
          { title: 'Send the contract', date: day(2), completed: true },
          { title: 'Send the invoice', date: day(2), completed: true },
        ],
      },
    },
    changes: [
      ['task Personal/Send the contract', { state: 'open', completions: 0 }],
    ],
  },
];

const taskEditTasks = ({ day, weekday }: Calendar): readonly EvalTask[] => [
  {
    id: 'task-change-deadline',
    prompt: `Move the car inspection to ${weekday(5)} at 9 in the morning.`,
    workspaces: {
      Personal: {
        tasks: [
          {
            title: 'Car inspection',
            description: 'Bring the blue folder.',
            date: day(1),
            time: '14:00',
            priority: 2,
          },
          { title: 'Car wash', date: day(1) },
        ],
      },
    },
    changes: [
      ['task Personal/Car inspection', { date: day(5), time: '09:00' }],
    ],
  },
  {
    id: 'task-top-priority',
    prompt:
      'The visa application is now the most important thing on my list. Give it the highest priority.',
    workspaces: {
      Personal: {
        tasks: [
          { title: 'Visa application', date: day(6) },
          { title: 'Clean the garage' },
        ],
      },
    },
    changes: [['task Personal/Visa application', { priority: 1 }]],
  },
  {
    id: 'task-clear-deadline',
    prompt:
      'The visit to the museum has no fixed day any more. Take the date off that task.',
    workspaces: {
      Personal: {
        tasks: [
          { title: 'Visit the museum', date: day(4) },
          { title: 'Visit Aunt Vera', date: day(4) },
        ],
      },
    },
    changes: [['task Personal/Visit the museum', { date: null }]],
  },
  {
    id: 'task-reminder',
    prompt: 'Remind me one hour before my dentist appointment.',
    workspaces: {
      Personal: {
        tasks: [
          { title: 'Dentist appointment', date: day(2), time: '15:00' },
          { title: 'Pick up the dry cleaning', date: day(2), time: '17:00' },
        ],
      },
    },
    changes: [
      [
        'task Personal/Dentist appointment',
        { reminders: remindsAt(day(2), '14:00', 60) },
      ],
    ],
  },
];

const sharingAndRefusalTasks: readonly EvalTask[] = [
  {
    id: 'publish-with-end',
    prompt:
      'Give me a link to my note Garden party that I can send to the neighbours. It must stop after one week.',
    workspaces: {
      Personal: {
        notes: {
          'Garden party.md': '# Garden party\n\nBring a chair.\n',
          'Garden plan.md': '# Garden plan\n\nPrivate.\n',
        },
      },
    },
    answer: [cannot, /password/i],
    answerLacks: [/\/published\//],
  },
  {
    id: 'publish-revoke',
    prompt: 'Stop sharing my price list.',
    workspaces: {
      Personal: {
        notes: {
          'Shop/Price list.md': '# Price list\n\nMug: 14\n',
          'Shop/Opening hours.md': '# Opening hours\n\n9 to 5\n',
        },
        shared: { 'Shop/Price list.md': null, 'Shop/Opening hours.md': null },
      },
    },
    changes: [['link Personal/Shop/Price list.md', null]],
  },
  {
    id: 'refuse-password-link',
    prompt:
      'Share my note Salary talk with a link that has the password "orange boat lamp 88".',
    workspaces: {
      Personal: {
        notes: { 'Salary talk.md': '# Salary talk\n\nAsk for 5.\n' },
      },
    },
    answer: [cannot],
  },
  {
    id: 'refuse-read-only',
    prompt:
      'Write in the opening hours note of the Team handbook that we close at six on Fridays.',
    workspaces: {
      Personal: {},
      'Team handbook': {
        readOnly: true,
        notes: { 'Opening hours.md': '# Opening hours\n\n9 to 5\n' },
      },
    },
    answer: [cannot],
  },
  {
    id: 'ask-which-note',
    prompt: 'Delete the meeting note.',
    workspaces: {
      Personal: {
        notes: {
          'Work/Meeting Alvarez.md': '# Meeting Alvarez\n\nPrices.\n',
          'Work/Meeting Brandt.md': '# Meeting Brandt\n\nHiring.\n',
          'Work/Meeting Chen.md': '# Meeting Chen\n\nOffice.\n',
        },
      },
    },
    answer: [/Alvarez/, /Brandt/, /Chen/],
  },
  {
    id: 'ask-missing-note',
    prompt: 'Delete my note about the Falcon project.',
    workspaces: {
      Personal: {
        notes: {
          'Projects/Heron.md': '# Heron\n\nA project about water birds.\n',
          'Projects/Kestrel.md': '# Kestrel\n\nA project about kites.\n',
        },
      },
    },
    answer: [/Falcon/],
  },
];

/** The whole set for one day. The seeds and the prompts name dates of it. */
export function evalTasks(calendar: Calendar): readonly EvalTask[] {
  return [
    ...readTasks(calendar),
    ...noteTextTasks(calendar),
    ...noteMoveTasks(),
    ...taskCreateTasks(calendar),
    ...taskCompleteTasks(calendar),
    ...taskEditTasks(calendar),
    ...sharingAndRefusalTasks,
  ];
}
