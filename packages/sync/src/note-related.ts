/**
 * The notes that are about the same things as one note.
 *
 * Three facts count: words that few other notes hold, tags, and links to the
 * same notes. Each fact counts more when fewer notes have it. A note that is
 * linked with this one already is left out, because a person knows it.
 */
import {
  foldText,
  indexTerms,
  wordsOf,
  type TextWord,
} from '@tidynotebook/core';
import type { Tag } from '@tidynotebook/markdown';
import type { RankedNote } from './note-ranking.ts';
import type { TermLists } from './term-lists.ts';

/** One note as this module reads it. */
export type ComparedNote = Omit<RankedNote, 'body'> & {
  readonly body: {
    readonly text: string;
    readonly folded: string;
    readonly length: number;
    readonly tags: readonly Tag[];
    /** The paths and the identifiers that the links of the note name. */
    readonly links: ReadonlySet<string>;
  } | null;
};

export type RelatedNote = {
  readonly fileId: string;
  readonly path: string;
  /** The best facts that both notes share, for the reason that a row shows. */
  readonly tags: readonly string[];
  readonly words: readonly string[];
  /** The paths of the notes that both notes link to. */
  readonly links: readonly string[];
};

/** How many words of the note count, the most telling first. */
const mostWords = 40;
/** How many shared facts of one kind a row can name. */
const mostReasons = 3;
/** A word in more notes than this part of all says nothing about a note. */
const commonPart = 0.1;
const commonNotes = 5;
const titleWeight = 2;
const linkWeight = 1.5;
/** A note with less than this part of the best score is not related. */
const enoughPart = 0.25;

/**
 * English words that join others. In a small workspace few notes hold them, so
 * the count of the notes cannot tell them from a word with a meaning.
 */
const joiningWords = new Set(
  'about after again against also although another around back because been before being below between both came cannot come could does doing done down during each either else even ever every from gets give goes going have having here however http https into itself just know like made make many might more most much must need neither never none nothing only onto other others over perhaps quite rather really same shall should since some something still such take than that their them then there therefore these they thing things this those though through together under until upon used using very want well went were what when where whether which while whom whose will with within without would your yours'.split(
    ' ',
  ),
);

/** A longer word, such as a key, says nothing and fills the row. */
const longestWord = 40;

/** Whether a word can say what a note is about. */
const isTelling = (term: string): boolean =>
  term.length <= longestWord &&
  !joiningWords.has(term) &&
  // Hiragana alone is mostly grammar.
  !/^(?:[\d.,]+|[\p{Script=Hiragana}ー]+|.)$/u.test(term) &&
  (term.length > 3 || /[^\p{ASCII}]/u.test(term));

type Shared = {
  score: number;
  readonly words: string[];
  readonly tags: string[];
  readonly links: string[];
  /** The runs with no spaces that count already, or `null` for none. */
  runs: Set<TextWord> | null;
};

/** One tag or one linked note of the open note, and the notes that have it. */
type Fact = {
  readonly kind: 'tags' | 'links';
  readonly shown: string;
  readonly holding: number[];
};

/** The terms of a note with their counts and the first word of each one. */
function termsIn(body: NonNullable<ComparedNote['body']>) {
  const terms = new Map<string, { count: number; readonly word: TextWord }>();
  for (const word of wordsOf(body.folded)) {
    const found = indexTerms(word);
    // The parts of a word such as `don't` are no words of their own.
    for (const term of word.unspaced ? found : found.slice(0, 1)) {
      const known = terms.get(term);
      if (known === undefined) terms.set(term, { count: 1, word });
      else known.count += 1;
    }
  }
  return terms;
}

/** A term as the note writes it. A fold can move the places of the words. */
function shownAs(
  term: string,
  word: TextWord,
  body: NonNullable<ComparedNote['body']>,
): string {
  if (word.unspaced) return term;
  const cut = body.text.slice(word.from, word.to);
  return foldText(cut) === word.text ? cut : word.text;
}

/** What a link can name a note by. */
const names = (note: ComparedNote): readonly string[] => [
  note.path,
  note.fileId,
];

/** Which notes have a tag of the open note or a link to one of `targets`. */
function factsOf(
  place: number,
  openTags: readonly Tag[],
  targets: readonly ComparedNote[],
  notes: readonly (ComparedNote | undefined)[],
): ReadonlySet<Fact> {
  const tagFacts = new Map<string, Fact>(
    openTags.map(({ key, name }) => [
      key,
      { kind: 'tags', shown: name, holding: [] },
    ]),
  );
  const linkFacts = new Map<string, Fact>(
    targets.flatMap((target) => {
      const fact: Fact = { kind: 'links', shown: target.path, holding: [] };
      return names(target).map((name) => [name, fact] as const);
    }),
  );
  if (tagFacts.size + linkFacts.size > 0)
    for (const [at, other] of notes.entries()) {
      if (at === place || !other?.body) continue;
      const held = new Set<Fact | undefined>();
      const { tags, links } = other.body;
      if (tagFacts.size > 0)
        for (const { key } of tags) held.add(tagFacts.get(key));
      if (linkFacts.size > 0)
        for (const name of links) held.add(linkFacts.get(name));
      for (const fact of held) fact?.holding.push(at);
    }
  return new Set([...tagFacts.values(), ...linkFacts.values()]);
}

const saturated = (count: number, length = 1): number =>
  count / (count + 0.4 + 0.8 * length);

export function relatedNotes<Note extends ComparedNote>(
  place: number,
  source: {
    readonly lists: TermLists;
    readonly entries: readonly (Note | undefined)[];
    readonly size: () => {
      readonly notes: number;
      readonly averageLength: number;
    };
  },
  limit: number,
): readonly RelatedNote[] {
  const { lists, entries: notes } = source;
  const size = source.size();
  const note = notes[place];
  if (note === undefined || note.body === null) return [];
  const { body } = note;
  const common = Math.max(commonNotes, size.notes * commonPart);
  const rarity = (holding: number): number =>
    Math.log(1 + size.notes / Math.max(1, holding));
  const linked = (other: Note): boolean =>
    names(other).some((name) => body.links.has(name)) ||
    names(note).some((name) => other.body?.links.has(name) === true);

  const shared = new Map<number, Shared>();
  const sharedWith = (other: number): Shared => {
    let found = shared.get(other);
    if (found === undefined) {
      found = { score: 0, words: [], tags: [], links: [], runs: null };
      shared.set(other, found);
    }
    return found;
  };

  const title = new Set(note.name.terms);
  const targets = notes.flatMap((target) =>
    target !== undefined && names(target).some((name) => body.links.has(name))
      ? [target]
      : [],
  );
  // A tag and the name of a linked note count as such, and not as words too.
  const counted = new Set([
    ...body.tags.flatMap(({ name }) =>
      wordsOf(foldText(name)).flatMap(indexTerms),
    ),
    ...targets.flatMap((target) => target.name.terms),
  ]);
  const telling = Array.from(termsIn(body), ([term, { count, word }]) => ({
    term,
    word,
    count,
    postings:
      isTelling(term) && !counted.has(term)
        ? lists.meanings(term, true)[0]?.postings
        : undefined,
  })).flatMap(({ term, word, count, postings }) => {
    const holding = postings?.bodies.length ?? 0;
    if (postings === undefined || holding < 2 || holding > common) return [];
    const weight =
      rarity(holding) * saturated(count) * (title.has(term) ? titleWeight : 1);
    return [{ term, word, postings, weight }];
  });
  telling.sort((left, right) => right.weight - left.weight);
  // The most telling word comes first, so the reasons of a row do too.
  for (const { term, word, postings, weight } of telling.slice(0, mostWords)) {
    const shown = shownAs(term, word, body);
    for (const [at, other] of postings.bodies.entries()) {
      if (other === place) continue;
      const found = sharedWith(other);
      // A run with no spaces gives many terms, and it is one word here.
      if (word.unspaced) {
        found.runs ??= new Set();
        if (found.runs.has(word)) continue;
        found.runs.add(word);
      }
      const length =
        (notes[other]?.body?.length ?? 0) / Math.max(1, size.averageLength);
      const count = Math.abs(postings.counts[at] ?? 0);
      found.score += weight * saturated(count, length);
      found.words.push(shown);
    }
  }

  for (const { kind, shown, holding } of factsOf(
    place,
    body.tags,
    targets,
    notes,
  ))
    for (const other of holding) {
      const found = sharedWith(other);
      found.score += linkWeight * rarity(holding.length + 1);
      found[kind].push(shown);
    }

  const found = Array.from(shared, ([at, facts]) => ({
    note: notes[at],
    facts,
  })).flatMap(({ note: other, facts }) =>
    other === undefined ||
    // One word can be a chance.
    facts.words.length + 2 * (facts.tags.length + facts.links.length) < 2 ||
    linked(other)
      ? []
      : [{ other, facts }],
  );
  found.sort(
    (left, right) =>
      right.facts.score - left.facts.score ||
      (left.other.path < right.other.path ? -1 : 1),
  );
  const enough = (found[0]?.facts.score ?? 0) * enoughPart;
  return found
    .filter(({ facts }) => facts.score >= enough)
    .slice(0, limit)
    .map(({ other, facts }) => ({
      fileId: other.fileId,
      path: other.path,
      words: facts.words.slice(0, mostReasons),
      tags: facts.tags.slice(0, mostReasons),
      links: facts.links.slice(0, mostReasons),
    }));
}
