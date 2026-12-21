import type { AlertTone } from '@tidynotebook/markdown';

/** One structural fact the preview decorated, in document order. */
export type PreviewNode =
  | { readonly kind: 'front-matter' }
  | { readonly kind: 'heading'; readonly level: number; readonly text: string }
  | {
      readonly kind: 'list-item';
      readonly depth: number;
      readonly ordered: boolean;
      /**
       * The value a reader shows for an ordered item, which is the start of
       * its list plus its place in it, or `null` for a bullet item.
       */
      readonly value: number | null;
    }
  | { readonly kind: 'task'; readonly checked: boolean }
  | { readonly kind: 'code-block'; readonly info: string }
  | {
      readonly kind: 'table';
      readonly rows: number;
      readonly columns: number;
    }
  | {
      readonly kind: 'quote';
      readonly depth: number;
      /** The alert tone the quote opens with, or `null` for a plain quote. */
      readonly tone: AlertTone | null;
    }
  | { readonly kind: 'thematic-break' }
  | {
      readonly kind: 'footnote-reference';
      /** The label as a reader matches it, in lower case. */
      readonly label: string;
    }
  | {
      readonly kind: 'footnote-definition';
      /** The label as a reader matches it, in lower case. */
      readonly label: string;
      /**
       * The structure inside the definition. The published page moves a
       * definition to the end of the page, so its content is reported with
       * it and not in the place of the note where it is written.
       */
      readonly structure: readonly PreviewNode[];
    };
