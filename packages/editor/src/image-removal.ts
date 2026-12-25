import {
  StateEffect,
  StateField,
  type EditorState,
  type TransactionSpec,
} from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import type { EditorView } from '@codemirror/view';
import { imageWidthEnd, sizedImageText } from '@tidynotebook/markdown';
import { editingTransaction } from './commands.ts';

type ImageReference = {
  readonly from: number;
  readonly to: number;
  readonly source: string;
};

/** The text of one image, which is the run between `![` and `]`. */
export function imageText(source: string): string {
  return /^!\[([^\]]*)\]/.exec(source)?.[1] ?? '';
}

/** The words and the width that the text of one image states. */
export function shownImage(text: string): {
  readonly content: string;
  readonly width?: number;
} {
  const { alt, width } = sizedImageText(text);
  return width === null ? { content: alt } : { content: alt, width };
}

const selectImage = StateEffect.define<ImageReference | null>();

/** Keep the selected occurrence separate from every other use of its attachment. */
export const imageRemovalTarget = StateField.define<ImageReference | null>({
  create: () => null,
  update: (target, transaction) => {
    for (const effect of transaction.effects)
      if (effect.is(selectImage)) return effect.value;
    if (target === null) return null;
    if (transaction.changes.touchesRange(target.from, target.to)) return null;
    return {
      ...target,
      from: transaction.changes.mapPos(target.from, 1),
      to: transaction.changes.mapPos(target.to, -1),
    };
  },
});

/** Select the syntax node at the pressed widget, including indented block images. */
export function imageReferenceAt(
  state: EditorState,
  position: number,
  source: string,
): ImageReference | null {
  let found: ImageReference | null = null;
  syntaxTree(state).iterate({
    from: position,
    to: state.doc.lineAt(position).to,
    enter: (node) => {
      if (found !== null || node.name !== 'Image' || node.from < position)
        return;
      if (
        state.doc.sliceString(position, node.from).trim() !== '' ||
        state.doc.sliceString(node.from, node.to) !== source
      )
        return;
      found = { from: node.from, to: node.to, source };
    },
  });
  return found;
}

/** True when the button in the note shows this reference and no other one. */
export function showsReference(
  view: EditorView,
  button: HTMLElement,
  { from, source }: ImageReference,
): boolean {
  const widget = button.parentElement;
  if (widget === null) return false;
  const position = view.posAtDOM(widget);
  return imageReferenceAt(view.state, position, source)?.from === from;
}

/** Puts the focus on the button of the picture, also when it is drawn again. */
export function focusImageButton(
  opener: HTMLElement,
  buttons: HTMLCollectionOf<Element> | undefined,
  shows: (button: HTMLElement) => boolean,
): boolean {
  const page = opener.ownerDocument;
  const focus = (): boolean => {
    const button = opener.isConnected
      ? opener
      : Array.from(buttons ?? []).find(
          (candidate) => candidate instanceof HTMLElement && shows(candidate),
        );
    if (!(button instanceof HTMLElement)) return false;
    button.focus({ preventScroll: true });
    return page.activeElement === button;
  };
  const focused = focus();
  // A table measures its columns for the new width in the next frame and draws
  // the button again, which drops the focus to the page.
  if (focused)
    requestAnimationFrame(() => {
      if (page.activeElement === page.body) focus();
    });
  return focused;
}

export function removeImageSpec(state: EditorState): TransactionSpec | null {
  const target = state.field(imageRemovalTarget, false);
  if (
    state.readOnly ||
    target === null ||
    target === undefined ||
    state.doc.sliceString(target.from, target.to) !== target.source
  )
    return null;
  const current = imageReferenceAt(state, target.from, target.source);
  if (current?.from !== target.from || current.to !== target.to) return null;
  return editingTransaction({
    changes: { from: target.from, to: target.to, insert: '' },
    selection: { anchor: target.from },
    effects: selectImage.of(null),
  });
}

/**
 * Writes another width after the words of the selected image, or takes it out.
 * The words do not change, so they stay one time when another person writes in
 * them or sets a width at the same time. An image whose text is also the name of
 * its definition keeps its text.
 */
export function resizeImageSpec(
  state: EditorState,
  width: number | null,
): TransactionSpec | null {
  const target = state.field(imageRemovalTarget, false) ?? null;
  if (state.readOnly || target === null) return null;
  const [, text] = /^!\[([^\]]*)\](?:\(|\[[^\]])/.exec(target.source) ?? [];
  const current = imageReferenceAt(state, target.from, target.source);
  if (text === undefined || current?.from !== target.from) return null;
  let cell = false;
  for (
    let node = syntaxTree(state).resolveInner(target.from, 1).parent;
    node !== null;
    node = node.parent
  )
    if (node.name === 'TableCell') cell = true;
  const start = target.from + '!['.length;
  const { alt } = sizedImageText(text);
  const end = imageWidthEnd(width, cell);
  const next = `${alt}${end}`;
  const added = next.length - text.length;
  return editingTransaction({
    changes:
      next === text
        ? []
        : { from: start + alt.length, to: start + text.length, insert: end },
    effects: selectImage.of({
      from: target.from,
      to: target.to + added,
      source: `![${next}${target.source.slice('!['.length + text.length)}`,
    }),
  });
}

/** Track the selected reference while the viewer is open. */
export function trackImageReference(
  view: Pick<EditorView, 'state' | 'composing'> & {
    readonly dispatch: (spec: TransactionSpec) => void;
  },
  position: number,
  source: string,
):
  | {
      /** The reference as the note holds it now. */
      readonly current: () => ImageReference | null;
      readonly remove?: (() => boolean) | undefined;
      readonly resize?: ((width: number | null) => boolean) | undefined;
    }
  | undefined {
  const target = imageReferenceAt(view.state, position, source);
  if (target === null) return undefined;
  view.dispatch({ effects: selectImage.of(target) });
  const write = (
    change: (state: EditorState) => TransactionSpec | null,
  ): boolean => {
    if (view.composing) return false;
    const spec = change(view.state);
    if (spec === null) return false;
    view.dispatch(spec);
    return true;
  };
  return {
    current: () => view.state.field(imageRemovalTarget, false) ?? null,
    ...(view.state.readOnly
      ? {}
      : {
          remove: () => write(removeImageSpec),
          resize: (width) => write((state) => resizeImageSpec(state, width)),
        }),
  };
}
