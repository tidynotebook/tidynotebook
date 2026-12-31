/**
 * The one-pane live Markdown editor.
 *
 * This module composes CodeMirror into the required Obsidian-like behavior:
 * Markdown source stays the document, the preview extension styles it in
 * place, and every change flows through CodeMirror transactions. The caller
 * owns one `EditorView` per open working copy and keeps it across React
 * rerenders; decorations, theme changes, and selection updates never replace
 * the document, so undo history, IME composition, selection, and clipboard
 * content survive them.
 */
import { readerKeys } from './reader-keys.ts';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { withinParseLimits } from '@tidynotebook/markdown';
import { noteScrollClassName } from '@tidynotebook/ui/static';
import {
  Compartment,
  EditorState,
  Prec,
  type Extension,
} from '@codemirror/state';
import {
  EditorView,
  highlightActiveLine,
  keymap,
  placeholder,
  type ViewUpdate,
} from '@codemirror/view';
import {
  editingTransaction,
  isTaskToggle,
  linkSpanAt,
  toggleTaskSpec,
  type EditorNavigation,
  type LinkTarget,
} from './commands.ts';
import { imageRemovalTarget } from './image-removal.ts';
import { isRefusedEdit, isRemoteChange } from './document-binding.ts';

/**
 * What a bound editor needs of the open note: its extensions and nothing
 * else. The screen holds the note itself.
 */
type BoundEditorDocument = { readonly extension: Extension };
import { editorCommands } from './extensions.ts';
import { editorTheme } from './editor-theme.ts';
import { focusMode, inFocusMode } from './focus-mode.ts';
import {
  closeSectionsSpec,
  foldMemory,
  type NoteMemory,
} from './fold-memory.ts';
import { openingPlace, placeMemory } from './place-memory.ts';
import { gatedMarkdown } from './grammar-gate.ts';
import { gutterClassName } from './hanging-source-theme.ts';
import { linkShowsMarks } from './live-preview/marks.ts';
import { revealSelection } from './reveal.ts';
import { isHidden } from './heading-fold.ts';
import { noteMarkdownExtensions } from './language.ts';
import { livePreview } from './live-preview.ts';
import {
  formatContextOf,
  plainTextContext,
  sameFormatContext,
  type FormatContext,
} from './format-context.ts';
import { tableGridView } from './table-grid.ts';
import { textDirection } from './text-direction.ts';
import { textMetrics } from './text-metrics.ts';
import {
  codeLanguageOpener,
  type CodeLanguageOpener,
} from './code-language.ts';
import { tableMenuOpener, type TableMenuOpener } from './table-menu-request.ts';
import { richWidgets, type RichWidgetResolvers } from './widgets.ts';
import { linkPreview, type LinkPreviewOpener } from './link-preview.ts';
import { spellCheck } from './spell-check.ts';
import { slashMenu, type SlashMenu } from './slash-menu.ts';
import { noteTags, type NoteTagSource } from './note-tags.ts';

/** Optional behavior beyond the required creation signature. */
export type CreateEditorOptions = {
  /** Opens link targets, for example through the application router. */
  readonly navigation?: EditorNavigation | undefined;
  /** Shows what a link leads to, before a person opens it. */
  readonly onLinkPreview?: LinkPreviewOpener | undefined;
  /** Runs the Save checkpoint, for example on Ctrl+S or Cmd+S. */
  readonly onSave?: (() => void) | undefined;
  /** Read-only rendering, for a preview that must not be edited. */
  readonly readOnly?: boolean | undefined;
  /**
   * The page has its gutter on both sides of the editor, and the scroller can
   * hold it. A preview in a box has no such gutter.
   */
  readonly holdsGutter?: boolean | undefined;
  /**
   * Asks the browser to check the spelling of the prose. Off when absent, so
   * History and a diff show no marks. Later changes use `setEditorSpellCheck`
   * without rebuild.
   */
  readonly spellCheck?: boolean | undefined;
  /** Starts in focus mode. Later changes use `setEditorFocusMode`. */
  readonly focusMode?: boolean | undefined;
  /** Starting palette. Later changes use `setEditorTheme` without rebuild. */
  readonly theme?: 'light' | 'dark' | undefined;
  /**
   * Rich preview resolvers for images, tables, math, and diagrams.
   *
   * The web composition injects attachment URLs, lazily loaded math, and the
   * isolated diagram frame here. When absent, rich regions still scan but
   * render as loading placeholders with their source, so the editor works
   * before the deferred modules arrive.
   */
  readonly rich?: RichWidgetResolvers | undefined;
  /**
   * The live document of the open note, bound to this view.
   *
   * A bound editor holds no document of its own: the text of the view and the
   * text of the note are one value, and Yjs holds the local undo. A plain
   * editor, which History and a diff use, leaves this absent and keeps the
   * CodeMirror history. `initialText` must state the text the binding holds.
   */
  readonly document?: BoundEditorDocument | undefined;
  /**
   * The text after work that came from the document rather than the person.
   *
   * A remote change and a repair reach a bound editor as a transaction of the
   * binding. They are not input of this device, so they never schedule a save
   * and never enter local undo. The screen reads the new text through the
   * reader it receives, when it needs it.
   */
  readonly onRemoteChange?: ((readText: () => string) => void) | undefined;
  /**
   * Hears a toggle of a task box, after the change of the toggle.
   *
   * A toggle is a whole action, so the screen saves it at once rather than
   * after a pause, and another device reads it in time.
   */
  readonly onTaskToggle?: (() => void) | undefined;
  /**
   * Hears where the caret stands for the formatting row: in a table or not.
   *
   * It runs once when the editor starts and again each time the answer
   * changes, so the row can show the tools that apply.
   */
  readonly onFormatContext?: ((context: FormatContext) => void) | undefined;
  /** Supplies the selected text on demand, or null when the selection clears. */
  readonly onSelectedTextChange?:
    ((read: (() => string) | null) => void) | undefined;
  /**
   * Opens the menu of a row or a column of a table, for its handle. The
   * application renders the menu, and runs its actions with `runTableAction`.
   */
  readonly onTableMenu?: TableMenuOpener | undefined;
  /**
   * Opens the languages of a code block. The application renders the menu and
   * sets the language with `setCodeLanguage`. No control shows when absent.
   */
  readonly onCodeLanguage?: CodeLanguageOpener | undefined;
  /**
   * The slash menu (issue 259), with the rows that the application gives.
   * No slash menu opens when absent.
   */
  readonly slashMenu?: SlashMenu | undefined;
  /**
   * The tags of the workspace, and what opens one. When absent, a tag has its
   * look and no action.
   */
  readonly tags?: NoteTagSource | undefined;
  /**
   * The sections that were closed the last time. The editor starts with them
   * closed. When absent, a note opens with all its sections open.
   */
  readonly folds?: NoteMemory | undefined;
  /**
   * The place where the person was the last time. When absent, a note opens at
   * its start.
   */
  readonly place?: NoteMemory | undefined;
};

/** Re-resolution of a link target for keyboard activation. */
function linkAtCursor(view: EditorView): LinkTarget | null {
  const position = view.state.selection.main.head;
  return linkSpanAt(view.state, position)?.target ?? null;
}

/** The theme compartment, so palette changes never rebuild the editor. */
const themeCompartment = new Compartment();

/** The rich preview compartment, so resolver changes never rebuild it. */
const richCompartment = new Compartment();

/** The access compartment, so a loaded role can unlock the same editor. */
const readOnlyCompartment = new Compartment();

/** The line an empty note shows until the person types. */
export const emptyNoteHint =
  'Start writing. Type / to add a block, or [[ to link a note.';

function noteAccessExtensions(readOnly: boolean): Extension {
  return [
    readOnly ? Prec.highest(readerKeys) : placeholder(emptyNoteHint),
    EditorState.readOnly.of(readOnly),
    EditorView.editable.of(!readOnly),
  ];
}

/** The focus mode compartment, so the mode never rebuilds the editor. */
const focusModeCompartment = new Compartment();

/** The spell check compartment, so the setting never rebuilds the editor. */
const spellCheckCompartment = new Compartment();

/**
 * The live preview half of the editor.
 *
 * Everything that decides how Markdown looks is composed here, in order:
 * the language and its code colors, the decoration layer, and the block
 * widget layer inside its compartment. Other composition (keymaps, search,
 * completion, paste) is added next to this call, never inside it.
 *
 * The language reads only a note within the limits of the one grammar
 * (`./grammar-gate.ts`). `within` is the answer for the first document, and
 * every later layer reads the syntax tree, so a note over a limit shows as
 * plain text.
 */
export function livePreviewExtensions(
  resolvers: RichWidgetResolvers,
  within = true,
): Extension {
  return [
    gatedMarkdown(noteMarkdownExtensions(), within),
    // The remote caret reads the replacement ranges from this update.
    Prec.high(livePreview()),
    textDirection(),
    richCompartment.of(richWidgets(resolvers)),
    tableGridView(),
    highlightActiveLine(),
    EditorView.editorAttributes.of({ class: noteScrollClassName }),
    // CodeMirror uses this extension for line measurement and caret placement.
    EditorView.lineWrapping,
  ];
}

/**
 * Creates the live Markdown editor inside `parent`.
 *
 * `onChange` receives a reader of the full text after every document change;
 * all other updates (selection, viewport, decorations, theme) stay silent. The
 * reader copies the text only when it is called, so a key on a long note costs
 * no copy of the note. The caller destroys the view when the working copy
 * closes and never writes the text back into the document, so undo and
 * composition stay intact.
 */
export function createEditor(
  parent: HTMLElement,
  initialText: string,
  onChange: (readText: () => string) => void,
  options: CreateEditorOptions = {},
): EditorView {
  const navigation = options.navigation ?? {};
  const readOnly = options.readOnly ?? false;

  const saveKeymap = keymap.of([
    {
      key: 'Mod-s',
      run: (): boolean => {
        options.onSave?.();
        return true;
      },
    },
    {
      key: 'Mod-Enter',
      run: (view): boolean => {
        const spec = toggleTaskSpec(view.state);
        if (spec === null) return false;
        view.dispatch(view.state.update(editingTransaction(spec)));
        return true;
      },
    },
    {
      key: 'Alt-Enter',
      run: (view): boolean => {
        const target = linkAtCursor(view);
        if (target === null) return false;
        navigation.onOpenLink?.(target);
        return true;
      },
    },
  ]);

  const bound = options.document;
  let sentContext = plainTextContext;
  const opened = EditorState.create({
    doc: initialText,
    extensions: [
      // The keys of a reader come before the keys that edit.
      readOnlyCompartment.of(noteAccessExtensions(readOnly)),
      imageRemovalTarget,
      // A bound editor takes its undo from Yjs, so the two histories never
      // both answer the same key.
      ...(bound === undefined ? [history()] : [bound.extension]),
      livePreviewExtensions(options.rich ?? {}, withinParseLimits(initialText)),
      themeCompartment.of(editorTheme(options.theme ?? 'dark')),
      options.holdsGutter === true
        ? EditorView.editorAttributes.of({ class: gutterClassName })
        : [],
      textMetrics(),
      ...(options.onLinkPreview === undefined
        ? []
        : [linkPreview(options.onLinkPreview)]),
      // After the keys of a link, so Alt+Enter opens a link first.
      saveKeymap,
      noteTags(options.tags),
      editorCommands(),
      ...(options.folds === undefined ? [] : [foldMemory(options.folds)]),
      ...(options.place === undefined ? [] : [placeMemory(options.place)]),
      ...(options.slashMenu === undefined
        ? []
        : [slashMenu(options.slashMenu)]),
      ...(options.onTableMenu === undefined
        ? []
        : [tableMenuOpener.of(options.onTableMenu)]),
      ...(options.onCodeLanguage === undefined
        ? []
        : [codeLanguageOpener.of(options.onCodeLanguage)]),
      keymap.of([
        ...defaultKeymap,
        ...(bound === undefined ? historyKeymap : []),
      ]),
      EditorView.updateListener.of((update: ViewUpdate): void => {
        if (update.selectionSet || update.docChanged) {
          if (options.onSelectedTextChange !== undefined) {
            const selection = update.state.selection.main;
            const previous = update.startState.selection.main;
            if (selection.empty) {
              if (!previous.empty) options.onSelectedTextChange(null);
            } else if (update.docChanged || !selection.eq(previous)) {
              options.onSelectedTextChange(() =>
                update.state.sliceDoc(selection.from, selection.to),
              );
            }
          }
          const context = formatContextOf(update.state);
          if (!sameFormatContext(context, sentContext))
            options.onFormatContext?.(context);
          sentContext = context;
        }
        if (!update.docChanged) return;
        const doc = update.state.doc;
        let text: string | null = null;
        const readText = (): string => (text ??= doc.toString());
        if (bound !== undefined && isRemoteChange(update)) {
          options.onRemoteChange?.(readText);
          return;
        }
        onChange(readText);
        if (update.transactions.some(isTaskToggle)) options.onTaskToggle?.();
      }),
      EditorView.domEventHandlers({
        // A link opens on a plain click, which is what the pointer over it
        // states, and one tap opens it on a touch screen for the same reason.
        //
        // A link that already shows its source is one that the
        // person edits, and the click places the caret instead.
        // The caret reaches a link with an arrow key or with a click beside
        // it, so every link stays editable with no modifier to learn.
        //
        // The main button only, and never with Shift, so a middle click and
        // an extended selection keep their meaning.
        mousedown: (event, view): boolean => {
          if (event.button !== 0 || event.shiftKey) return false;
          const position = view.posAtCoords({
            x: event.clientX,
            y: event.clientY,
          });
          if (position === null || position === undefined) return false;
          if (isHidden(view.state, position)) return false;
          const link = linkSpanAt(view.state, position);
          if (link === null) return false;
          if (linkShowsMarks(view.state, link, revealSelection(view.state)))
            return false;
          navigation.onOpenLink?.(link.target);
          event.preventDefault();
          return true;
        },
      }),
      // The content element carries the accessible name. The wrapper around
      // it must not declare a second text box (UI-26, MD-19).
      EditorView.contentAttributes.of({ 'aria-label': 'Note text' }),
      spellCheckCompartment.of(spellCheck(options.spellCheck ?? false)),
      focusModeCompartment.of(focusMode(options.focusMode ?? false)),
    ],
  });

  const closing = closeSectionsSpec(opened, options.folds?.read() ?? []);
  const folded = closing === null ? opened : opened.update(closing).state;
  const { selection, ...scroll } = openingPlace(
    folded,
    options.place?.read() ?? [],
  );
  const state = selection === null ? folded : folded.update(selection).state;
  const view = new EditorView({
    state,
    parent,
    ...scroll,
    dispatchTransactions: (transactions, target) => {
      if (!transactions.some(isRefusedEdit)) target.update(transactions);
    },
  });
  view.dom.setAttribute('data-notesapp-theme', options.theme ?? 'dark');
  sentContext = formatContextOf(state);
  options.onFormatContext?.(sentContext);
  return view;
}

/**
 * Switches the editor palette without rebuilding it.
 *
 * Only the theme compartment is reconfigured, so the document, undo history,
 * selection, and any active IME composition stay exactly where they are.
 */
export function setEditorTheme(
  view: EditorView,
  theme: 'light' | 'dark',
): void {
  view.dispatch({
    effects: themeCompartment.reconfigure(editorTheme(theme)),
  });
  view.dom.setAttribute('data-notesapp-theme', theme);
}

/**
 * Applies a changed workspace role without replacing the editor.
 *
 * The document, history, selection, and composition remain in the same
 * editor state while CodeMirror updates its editing permission.
 */
export function setEditorReadOnly(view: EditorView, readOnly: boolean): void {
  view.dispatch({
    effects: readOnlyCompartment.reconfigure(noteAccessExtensions(readOnly)),
  });
}

/**
 * Turns the spell check of the browser on or off without a rebuild.
 *
 * Only the spell check compartment is reconfigured, so the document, undo
 * history, selection, and any active IME composition stay where they are.
 */
export function setEditorSpellCheck(view: EditorView, enabled: boolean): void {
  view.dispatch({
    effects: spellCheckCompartment.reconfigure(spellCheck(enabled)),
  });
}

/**
 * Turns focus mode on or off without a rebuild of the editor. The note takes the
 * focus when the mode starts, because the text is quiet only with the focus.
 */
export function setEditorFocusMode(view: EditorView, enabled: boolean): void {
  const starts = enabled && !inFocusMode(view);
  view.dispatch({
    effects: focusModeCompartment.reconfigure(focusMode(enabled)),
  });
  if (starts) view.focus();
}

/**
 * Switches the rich preview resolvers without rebuilding the editor.
 *
 * Only the rich compartment is reconfigured, so the document, undo history,
 * selection, and any active IME composition stay exactly where they are. The
 * web composition calls this when lazily loaded math arrives, when
 * attachment URLs resolve, and when the theme changes the diagram palette.
 */
export function setEditorRich(
  view: EditorView,
  resolvers: RichWidgetResolvers,
): void {
  view.dispatch({
    effects: richCompartment.reconfigure(richWidgets(resolvers)),
  });
}
