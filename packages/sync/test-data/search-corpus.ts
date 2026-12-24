/**
 * A large synthetic workspace and the queries that a person would type in it.
 *
 * Each query names the note that must come first. The other notes are noise
 * that shares words with the targets, so a search that only filters, or that
 * orders by path, does not find the target first.
 */
import type { LocalSearchFile } from '../src/note-index.ts';
import { seededRandom } from './random.ts';

export type CorpusFile = LocalSearchFile & { readonly updatedAt: string };

export type RankedQuery = {
  readonly query: string;
  /** The path of the note that must come first. */
  readonly first: string;
  readonly about: string;
};

const commonWords =
  'the and for with from about after again team work week note list idea plan call mail time week month report draft review open close send read write check change update meeting project customer order price number table result detail start end first last next small large quick slow early late home office paper travel food water garden music book page image system server client device build test ship fix issue error state value field model view'.split(
    ' ',
  );

const syllables =
  'ba be bi bo bu da de di do du fa fe fi fo ga ge go ha he hi ka ke ki ko la le li lo lu ma me mi mo na ne ni no pa pe pi po ra re ri ro sa se si so ta te ti to va ve vi vo za ze zo'.split(
    ' ',
  );

const folders = [
  'Archive',
  'Archive/2024',
  'Areas/Health',
  'Areas/Money',
  'Journal',
  'Meetings',
  'Projects/Atlas',
  'Projects/Beacon',
  'Reading',
  'Reference',
];

const day = 86_400_000;
const newest = Date.parse('2026-12-20T09:00:00Z');

/** The notes that the queries ask for, and the near misses beside them. */
const written: readonly (readonly [
  path: string,
  text: string,
  daysAgo: number,
])[] = [
  [
    'Home/Kitchen renovation.md',
    '# Kitchen renovation\n\nThe oven goes next to the window. The electrician comes on Monday.\n',
    40,
  ],
  [
    'Archive/House ideas.md',
    'After the kitchen we can start the renovation of the bathroom. The kitchen comes first.\n',
    12,
  ],
  [
    'Archive/A renovation of the old kitchen table.md',
    'Sand it, then oil it.\n',
    300,
  ],
  ['Areas/Money/Budget.md', 'Rent, food and savings of each month.\n', 90],
  [
    'Areas/Money/Archive budget of the holiday of 2021.md',
    'Hotel and flights.\n',
    900,
  ],
  ['Areas/Money/Budgeting apps compared.md', 'Three apps, one table.\n', 5],
  [
    'Projects/Atlas/Q3.md',
    '# Q3\n\n## Quarterly planning\n\nThree goals and one owner for each goal.\n',
    60,
  ],
  [
    'Archive/2024/Agenda.md',
    'We moved the quarterly numbers. The planning of the party is open.\n',
    20,
  ],
  [
    'Reading/Training notes.md',
    'The instructor said it twice: slow is smooth and smooth is fast. Then we started again.\n',
    200,
  ],
  [
    'Archive/Drills.md',
    'Smooth is what we want. It is slow at first, and slow is fine.\n',
    3,
  ],
  [
    'Reference/旅行の計画.md',
    '来年の春に京都旅行をします。桜の季節なので早めに予約する。\n',
    70,
  ],
  ['Reference/东京.md', '我们在东京住了三天，天气很好。\n', 50],
  ['Reading/Cafés in Lisbon.md', 'Three places with good light.\n', 120],
  [
    'Areas/Health/Appointments.md',
    'The dentist appointment is on Thursday. Bring the insurance card.\n',
    15,
  ],
  [
    'Reference/Database upkeep.md',
    '# Database upkeep\n\nVacuum removes dead rows. Autovacuum starts a vacuum when a table changed enough. Run vacuum by hand after a large delete in Postgres.\n',
    400,
  ],
  [
    'Archive/Apartment.md',
    'We need a new vacuum for the carpet. The neighbour works on Postgres.\n',
    30,
  ],
  ['Meetings/Standup 2026-12-18.md', 'Short round, no blockers.\n', 2],
  ['Meetings/Standup 2026-11-02.md', 'Short round, two blockers.\n', 48],
  ['Meetings/Standup 2026-10-05.md', 'Short round, one blocker.\n', 76],
  [
    'Meetings/Meeting with Anna.md',
    'She wants a simple offer. The pricing has three steps.\n',
    33,
  ],
  [
    'Meetings/Annual meeting.md',
    'The pricing page came up. Anna was ill.\n',
    33,
  ],
  ['Reference/Fahrplan der Straßenbahn.md', 'Linie 4 und Linie 9.\n', 220],
  [
    'Projects/Beacon/Release checklist.md',
    '- [ ] Write the changelog\n- [ ] Tag the version\n',
    25,
  ],
  [
    'Archive/Checklist of the trailer.md',
    'Lights, tyres, brakes. After the release of the brake, test it.\n',
    25,
  ],
  [
    'Projects/Beacon/Authentication.md',
    'The session token expires after one hour. Refresh it before that.\n',
    11,
  ],
  [
    'Projects/Atlas/Node.js upgrade.md',
    'The new version changes the test runner.\n',
    18,
  ],
  [
    'Archive/Garden node.md',
    'Each node of the plant grows a leaf. The js folder is empty.\n',
    1,
  ],
];

export const rankedQueries: readonly RankedQuery[] = [
  {
    query: 'kitchen renovation',
    first: 'Home/Kitchen renovation.md',
    about: 'whole name',
  },
  {
    query: 'renovation kitchen',
    first: 'Home/Kitchen renovation.md',
    about: 'other order',
  },
  {
    query: 'kichen renovation',
    first: 'Home/Kitchen renovation.md',
    about: 'typing error in a name',
  },
  {
    query: 'kitch reno',
    first: 'Home/Kitchen renovation.md',
    about: 'starts of words',
  },
  {
    query: 'budget',
    first: 'Areas/Money/Budget.md',
    about: 'whole name before a part of a name',
  },
  {
    query: 'quarterly planning',
    first: 'Projects/Atlas/Q3.md',
    about: 'heading before text',
  },
  {
    query: '"slow is smooth"',
    first: 'Reading/Training notes.md',
    about: 'exact phrase',
  },
  {
    query: 'slow is smooth',
    first: 'Reading/Training notes.md',
    about: 'words side by side',
  },
  {
    query: '京都',
    first: 'Reference/旅行の計画.md',
    about: 'text without spaces',
  },
  {
    query: '计划 东京',
    first: '',
    about: 'words that no note holds together',
  },
  {
    query: 'cafes lisbon',
    first: 'Reading/Cafés in Lisbon.md',
    about: 'no accent',
  },
  {
    query: 'dentist apointment',
    first: 'Areas/Health/Appointments.md',
    about: 'typing error in the text',
  },
  {
    query: 'postgres vacuum',
    first: 'Reference/Database upkeep.md',
    about: 'the note about it before a mention',
  },
  {
    query: 'standup',
    first: 'Meetings/Standup 2026-12-18.md',
    about: 'newest of equal names',
  },
  {
    query: 'anna pricing',
    first: 'Meetings/Meeting with Anna.md',
    about: 'one word in the name and one in the text',
  },
  {
    query: 'strassenbahn',
    first: 'Reference/Fahrplan der Straßenbahn.md',
    about: 'ss for ß',
  },
  {
    query: 'bahn',
    first: 'Reference/Fahrplan der Straßenbahn.md',
    about: 'end of a word',
  },
  {
    query: 'release checklist',
    first: 'Projects/Beacon/Release checklist.md',
    about: 'name before name and text',
  },
  {
    query: 'token expires',
    first: 'Projects/Beacon/Authentication.md',
    about: 'words of the text',
  },
  {
    query: 'node.js',
    first: 'Projects/Atlas/Node.js upgrade.md',
    about: 'a mark inside a word',
  },
  {
    query: 'authetnication',
    first: 'Projects/Beacon/Authentication.md',
    about: 'two letters in the wrong order',
  },
];

/** A workspace of `count` notes, the same at each call. */
export function searchCorpus(count: number): readonly CorpusFile[] {
  const seeded = seededRandom(35);
  const random = (): number => seeded.below(1_000_000) / 1_000_000;
  const pick = <Item>(items: readonly Item[]): Item => {
    const item = items[Math.floor(random() ** 1.5 * items.length)];
    if (item === undefined) throw new Error('The list is empty.');
    return item;
  };
  const rareWords = Array.from({ length: 24_000 }, () =>
    Array.from({ length: 2 + Math.floor(random() * 3) }, () =>
      pick(syllables),
    ).join(''),
  );
  // The noise holds the words of the queries as well, never two of one query
  // in one note, so each query has many notes that hold a part of it.
  const queryWords = [
    'kitchen',
    'renovation',
    'budget',
    'quarterly',
    'planning',
    'smooth',
    'postgres',
    'vacuum',
    'pricing',
    'release',
    'checklist',
    'token',
    'node',
  ];
  const sentence = (): string => {
    const words = Array.from({ length: 6 + Math.floor(random() * 12) }, () =>
      random() < 0.62 ? pick(commonWords) : pick(rareWords),
    );
    const text = words.join(' ');
    return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
  };
  const files = written.map(([path, text, daysAgo], index): CorpusFile => ({
    fileId: `target-${String(index)}`,
    path,
    revisionId: `target-revision-${String(index)}`,
    text,
    updatedAt: new Date(newest - daysAgo * day).toISOString(),
  }));
  for (let index = files.length; index < count; index += 1) {
    const name = `${pick(commonWords)} ${pick(rareWords)} ${String(index)}`;
    const paragraphs = Array.from(
      { length: 2 + Math.floor(random() * 9) },
      () =>
        Array.from({ length: 1 + Math.floor(random() * 5) }, sentence).join(
          ' ',
        ),
    );
    if (random() < 0.3) paragraphs.push(`Also the ${pick(queryWords)}.`);
    files.push({
      fileId: `noise-${String(index)}`,
      path: `${pick(folders)}/${name.charAt(0).toUpperCase()}${name.slice(1)}.md`,
      revisionId: `noise-revision-${String(index)}`,
      text: `# ${name}\n\n${paragraphs[0] ?? ''}\n\n## ${pick(commonWords)} ${pick(rareWords)}\n\n${paragraphs.slice(1).join('\n\n')}\n`,
      updatedAt: new Date(newest - random() * 700 * day).toISOString(),
    });
  }
  return files;
}
