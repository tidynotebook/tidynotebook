/** The search of notes: its use case, its words and its order. */
export type {
  ExcerptPart,
  SearchAnswer,
  SearchHit,
  SearchKind,
} from './service.ts';
export {
  defaultSearchLimit,
  maxSearchLimit,
  searchFiles,
  searchLimit,
} from './service.ts';
export type { NameWords, QueryPart, TextWord } from './words.ts';
export {
  foldText,
  holdsWords,
  indexTerms,
  isPreferred,
  maxQueryLength,
  nameScore,
  nameWords,
  queryParts,
  wordsOf,
} from './words.ts';
export { countTerms, folderTerms, noteTitle, termsIn } from './terms.ts';
export type { NoteSignals } from './signals.ts';
export { signalBoost } from './signals.ts';
export type {
  FilteredQuery,
  FilterName,
  NoteContent,
  NoteFilter,
  NoteState,
  OpenFilter,
} from './filters.ts';
export {
  filterBeingTyped,
  filterNames,
  filterValues,
  holdsQuote,
  inFolder,
  readFilters,
  renameTagFilters,
} from './filters.ts';
export type { NoteExcerpts } from './excerpt.ts';
export { excerptOf, excerptsOf } from './excerpt.ts';
export type { Meaning, Postings } from './meanings.ts';
export {
  enoughNotes,
  insideWeightOf,
  mistypedWords,
  wordWeights,
} from './meanings.ts';
export type { RankedNote, WordLists } from './ranking.ts';
export { holdsText, queryTerms, rankMatches } from './ranking.ts';
export { typingErrors } from './typing-errors.ts';
