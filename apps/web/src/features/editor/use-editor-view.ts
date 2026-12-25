import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import {
  createEditor,
  plainTextContext,
  setEditorFocusMode,
  setEditorReadOnly,
  setEditorRich,
  setEditorSpellCheck,
  setEditorTheme,
  takeMarginTaps,
  taskBoxClassName,
  type EditorView,
  type FormatContext,
  type LinkPreviewRequest,
  type LinkTarget,
  type NoteMemory,
  type NoteTagSource,
  type RichWidgetResolvers,
  type SlashMenu,
  type CodeLanguageRequest,
  type TableMenuRequest,
} from '@tidynotebook/editor';
import { useSpellCheck } from '../../app/session.ts';
import { useTheme } from '../../app/theme.ts';
import { useViewSwitch } from '../../app/use-view-switch.ts';
import { namesNote } from '../../lib/note-link.ts';
import { shouldFocusNewNoteOnOpen } from '../../lib/note-name-input.ts';
import { focusMode } from '../../lib/view-switch.ts';
import { useActiveNoteControl } from './active-note-context.ts';
import type { NoteSession } from './note-session.ts';
import type { ScreenNote } from './screen-note.ts';
import { recordTiming } from './timing.ts';
import { textHasFocus, waitForInput } from './waiting-caret.ts';

export type EditorViewInput = {
  readonly viewRef: RefObject<EditorView | null>;
  readonly session: NoteSession;
  readonly screen: ScreenNote;
  readonly workingCopyId: string;
  readonly inputBlocked: boolean;
  readonly rich: RichWidgetResolvers;
  readonly slashMenu: SlashMenu;
  readonly onOpenLink: (target: LinkTarget) => void;
  readonly tags: NoteTagSource;
  readonly folds: NoteMemory;
  readonly place: NoteMemory;
  /** Hears that the document changed, by this person or another device. */
  readonly changed: () => void;
  readonly watchHistory: (view: EditorView) => () => void;
};

/**
 * The one editor view of the working copy.
 *
 * The view is made once for a working copy and ends when the copy closes. A
 * later render never touches its document: a theme, a spell check or a new
 * resolver changes one compartment, so the undo history, an IME composition,
 * the selection and the clipboard survive it.
 */
export function useEditorView({
  viewRef,
  session,
  screen,
  workingCopyId,
  inputBlocked,
  rich,
  slashMenu,
  onOpenLink,
  tags,
  folds,
  place,
  changed,
  watchHistory,
}: EditorViewInput) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  // The page margin beside the text. A tap on it beside a task box is a tap at
  // the start of that line, so the editor takes it.
  const marginRef = useRef<HTMLDivElement | null>(null);
  const { resolved: theme } = useTheme();
  const spellCheck = useSpellCheck();
  const quiet = useViewSwitch(focusMode);
  const activeNote = useActiveNoteControl();
  const [formatContext, setFormatContext] =
    useState<FormatContext>(plainTextContext);
  const [linkPreview, setLinkPreview] = useState<LinkPreviewRequest | null>(
    null,
  );
  const [tableMenu, setTableMenu] = useState<TableMenuRequest | null>(null);
  const [codeLanguage, setCodeLanguage] = useState<CodeLanguageRequest | null>(
    null,
  );
  // The resolvers that the view holds, so the view never takes the ones that
  // it was made with again.
  const viewRichRef = useRef<RichWidgetResolvers | null>(null);

  // A view that stops its input loses the focus, so this reads it first.
  const hadFocusRef = useRef(false);
  useLayoutEffect(() => {
    const view = viewRef.current;
    hadFocusRef.current = view !== null && textHasFocus(view);
    if (view !== null) setEditorReadOnly(view, inputBlocked);
  }, [viewRef, inputBlocked]);

  const openView = useEffectEvent((container: HTMLElement): (() => void) => {
    const { note, release } = screen.holdNote();
    const view = createEditor(
      container,
      session.text(),
      (readText) => {
        const startedAt = performance.now();
        changed();
        session.typed(readText);
        recordTiming('notesapp.typing-handler', startedAt);
      },
      {
        navigation: { onOpenLink },
        tags,
        folds,
        place,
        onLinkPreview: (request) => {
          const hasCard = namesNote(request.target, session.name.path.current);
          if (hasCard) setLinkPreview(request);
          return hasCard;
        },
        onSave: session.versions.flush,
        theme,
        spellCheck,
        focusMode: quiet,
        rich,
        document: note,
        readOnly: inputBlocked,
        onFormatContext: setFormatContext,
        onSelectedTextChange: activeNote.selectText,
        onTableMenu: setTableMenu,
        onCodeLanguage: setCodeLanguage,
        slashMenu,
        // A toggle of a task box is a whole action, so it saves at once and
        // another device reads it before the person reaches that device. Two
        // toggles of one box that cross still merge to one state on the server.
        onTaskToggle: session.versions.flush,
        onRemoteChange: (readText) => {
          changed();
          session.received(readText);
        },
      },
    );
    const stopHistory = watchHistory(view);
    viewRef.current = view;
    viewRichRef.current = rich;
    activeNote.register(view);
    const margin = marginRef.current;
    const stopMarginTaps =
      margin === null ? null : takeMarginTaps(view, margin);
    return () => {
      stopHistory();
      stopMarginTaps?.();
      viewRef.current = null;
      viewRichRef.current = null;
      activeNote.register(null);
      view.destroy();
      release();
    };
  });
  useLayoutEffect(() => {
    const container = containerRef.current;
    return container === null ? undefined : openView(container);
  }, [workingCopyId]);

  // The view opens its input in a layout effect, so it takes the focus here.
  useEffect(() => {
    const view = viewRef.current;
    if (view === null || !inputBlocked) return undefined;
    // A touch gives the focus to a part of the page that holds the text.
    const end = waitForInput(
      view,
      () => document.activeElement?.contains(view.contentDOM) ?? true,
      (pressed) =>
        pressed instanceof Element &&
        pressed.closest(`.${taskBoxClassName}`) !== null,
      hadFocusRef.current,
    );
    return () => end(viewRef.current === view);
  }, [viewRef, workingCopyId, inputBlocked]);

  useEffect(() => {
    const view = viewRef.current;
    if (view === null || viewRichRef.current === rich) return;
    viewRichRef.current = rich;
    setEditorRich(view, rich);
  }, [viewRef, rich]);
  useEffect(() => {
    if (viewRef.current !== null) setEditorTheme(viewRef.current, theme);
  }, [viewRef, theme]);
  useEffect(() => {
    if (viewRef.current !== null)
      setEditorSpellCheck(viewRef.current, spellCheck);
  }, [viewRef, spellCheck]);
  useEffect(() => {
    if (viewRef.current !== null) setEditorFocusMode(viewRef.current, quiet);
  }, [viewRef, quiet]);

  return {
    containerRef,
    marginRef,
    formatContext,
    linkPreview,
    closeLinkPreview: useCallback(() => setLinkPreview(null), []),
    tableMenu,
    closeTableMenu: useCallback(() => setTableMenu(null), []),
    codeLanguage,
    closeCodeLanguage: useCallback(() => setCodeLanguage(null), []),
  };
}

/** Moves the caret into the text of a new note, on a device with a keyboard. */
export function useFocusNewNote(
  viewRef: RefObject<EditorView | null>,
  focusText: boolean,
): void {
  useEffect(() => {
    if (
      focusText &&
      shouldFocusNewNoteOnOpen(
        window.matchMedia('(hover: none) and (pointer: coarse)').matches,
      )
    )
      viewRef.current?.focus();
  }, [viewRef, focusText]);
}
