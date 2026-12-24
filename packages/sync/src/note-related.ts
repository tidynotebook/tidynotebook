/**
 * The notes that are about the same things as one note.
 *
 * Three facts count: words that few other notes hold, tags, and links to the
 * same notes. Each fact counts more when fewer notes have it. A note that is
 * linked with this one already is left out, because a person knows it.
 */
import { foldText, indexTerms, wordsOf } from '@tidynotebook/core';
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
  'about after also been before could does each from have here into just more most only other over should some such than that their them then there these they this those very were what when where which while will with would your'.split(
    ' ',
  ),
);

/** Whether a word can say what a note is about. */
const isTelling = (term: string): boolean =>
  !joiningWords.has(term) &&
  !/^[\d.,]+$/.test(term) &&
  (term.length > 3 || /[^\p{ASCII}]/u.test(term));

type Shared = {
  score: number;
  readonly words: string[];
  readonly tags: string[];
  readonly links: string[];
};

/** The words of a note with their counts and the text of the first one. */
function wordsIn(body: NonNullable<ComparedNote['body']>) {
  const words = new Map<string, { count: number; readonly shown: string }>();
  const sameLength = body.text.length === body.folded.length;
  for (const word of wordsOf(body.folded))
    for (const term of indexTerms(word)) {
      const known = words.get(term);
      if (known !== undefined) known.count += 1;
      else
        words.set(term, {
          count: 1,
          shown:
            sameLength && term === word.text
              ? body.text.slice(word.from, word.to)
              : term,
        });
    }
  return words;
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
  const names = (other: ComparedNote): readonly string[] => [
    other.path,
    other.fileId,
  ];
  const linked = (other: Note): boolean =>
    names(other).some((name) => body.links.has(name)) ||
    names(note).some((name) => other.body?.links.has(name) === true);

  const shared = new Map<number, Shared>();
  const add = (
    other: number,
    score: number,
    kind: 'words' | 'tags' | 'links',
    shown: string,
  ): void => {
    if (other === place) return;
    let found = shared.get(other);
    if (found === undefined) {
      found = { score: 0, words: [], tags: [], links: [] };
      shared.set(other, found);
    }
    found.score += score;
    found[kind].push(shown);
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
  const telling = Array.from(wordsIn(body), ([term, { count, shown }]) => ({
    term,
    shown,
    count,
    postings:
      isTelling(term) && !counted.has(term)
        ? lists.meanings(term, true)[0]?.postings
        : undefined,
  })).flatMap(({ term, shown, count, postings }) => {
    const holding = postings?.bodies.length ?? 0;
    if (postings === undefined || holding < 2 || holding > common) return [];
    const weight =
      rarity(holding) * saturated(count) * (title.has(term) ? titleWeight : 1);
    return [{ shown, postings, weight }];
  });
  telling.sort((left, right) => right.weight - left.weight);
  // The most telling word comes first, so the reasons of a row do too.
  for (const { shown, postings, weight } of telling.slice(0, mostWords))
    for (const [at, other] of postings.bodies.entries()) {
      const length =
        (notes[other]?.body?.length ?? 0) / Math.max(1, size.averageLength);
      const count = Math.abs(postings.counts[at] ?? 0);
      add(other, weight * saturated(count, length), 'words', shown);
    }

  const facts = [
    ...body.tags.map((tag) => ({
      kind: 'tags' as const,
      shown: tag.name,
      has: (other: Note) => other.body?.tags.some(({ key }) => key === tag.key),
    })),
    ...targets.map((target) => ({
      kind: 'links' as const,
      shown: target.path,
      has: (other: Note) =>
        names(target).some((name) => other.body?.links.has(name)),
    })),
  ];
  for (const { kind, shown, has } of facts) {
    const holding: number[] = [];
    for (const [at, other] of notes.entries())
      if (other !== undefined && has(other) === true) holding.push(at);
    for (const other of holding)
      add(other, linkWeight * rarity(holding.length), kind, shown);
  }

  const found = Array.from(shared, ([at, facts]) => ({
    note: notes[at],
    facts,
  })).flatMap(({ note: other, facts }) =>
    other === undefined ||
    linked(other) ||
    // One word can be a chance.
    facts.words.length + 2 * (facts.tags.length + facts.links.length) < 2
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
