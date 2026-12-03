import type { ContentSearch } from './palette-items.ts';

/** Each search result belongs to one input and workspace. */
export type ContentSearchAnswer = {
  readonly request: object;
  readonly result: ContentSearch;
  readonly pending: boolean;
};

/** Old results must not supply snippets or an empty state for a new input. */
export function currentContentSearch(
  request: object,
  answer: ContentSearchAnswer | null,
): ContentSearch | null {
  return answer?.request === request ? answer.result : null;
}

/** Starts one search. Cancellation prevents a late answer from changing the list. */
export function startContentSearch(
  request: object,
  read: (showEarly: (result: ContentSearch) => void) => Promise<ContentSearch>,
  publish: (answer: ContentSearchAnswer) => void,
): { readonly done: Promise<void>; readonly cancel: () => void } {
  let cancelled = false;
  const show = (result: ContentSearch, pending: boolean): void => {
    if (!cancelled) publish({ request, result, pending });
  };
  return {
    done: read((result) => show(result, true)).then((result) =>
      show(result, false),
    ),
    cancel: () => {
      cancelled = true;
    },
  };
}
