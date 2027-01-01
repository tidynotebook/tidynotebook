/**
 * Public entry point of the live Markdown editor package.
 *
 * The package knows Markdown and local editor commands only. It never
 * imports endpoints, database tables, token storage, or the generated API
 * client; navigation leaves through injected callbacks.
 */
export type {
  AlignedLine,
  DiffHunk,
  DiffResult,
  HunkDecision,
  LineChangeCount,
} from './unified-diff.ts';
export {
  alignLines,
  compareLines,
  countHunkLines,
  diffContextLines,
  maxDiffEdits,
  mergeHunks,
} from './unified-diff.ts';
export type { CreateEditorOptions } from './create-editor.ts';
export {
  createEditor,
  emptyNoteHint,
  livePreviewExtensions,
  setEditorFocusMode,
  setEditorReadOnly,
  setEditorRich,
  setEditorSpellCheck,
  setEditorTheme,
} from './create-editor.ts';
export type {
  EditorNavigation,
  LinkSpan,
  LinkTarget,
  TaskBox,
} from './commands.ts';
export type { LinkPreviewRequest } from './link-preview.ts';
export type { NoteChoice, NoteLinkSource } from './completion.ts';
export {
  codeLanguageLabel,
  setCodeLanguage,
  type CodeLanguageRequest,
} from './code-language.ts';
export type { SlashCommand, SlashMenu } from './slash-menu.ts';
export { codeCommands, insertCommands } from './insert-block.ts';
export type { BlockNoun } from './block-actions.ts';
export { blockUnitAt, runBlockAction } from './block-actions.ts';
export { textToMove, type MovingText } from './move-out.ts';
export { repairTable, repairTableSpec } from './repair-table.ts';
export { showFoundPlace } from './found-place.ts';
export type { NoteMemory } from './fold-memory.ts';
export type { FoldAction } from './heading-fold.ts';
export {
  foldActionsOf,
  runFoldAction,
  showHiddenText,
} from './heading-fold.ts';
export type { NoteTagSource, TagChoice } from './note-tags.ts';
export { noteLinkText } from './completion.ts';
export { openFindAndReplace, setNoteLinkSource } from './extensions.ts';
export type { FormatAction, FormatActionId, FormatScope } from './keymaps.ts';
export type { TableActionId } from './table-actions.ts';
export {
  formatActionApplies,
  formatActionOf,
  formatActions,
  runFormatAction,
  runTableAction,
} from './keymaps.ts';
export type {
  ScreenRect,
  TableMenuOpener,
  TableMenuRequest,
} from './table-menu-request.ts';
export { tableControlLabels } from './table-controls.ts';
export type { FormatContext } from './format-context.ts';
export { plainTextContext } from './format-context.ts';
export { htmlToMarkdown } from './paste.ts';
export { takeMarginTaps, taskBoxClassName } from './list-marker.ts';
export type { EditorState } from '@codemirror/state';
export { EditorView } from '@codemirror/view';
export {
  findTaskBox,
  insertPlacedText,
  insertText,
  linkSpanAt,
  taskToggleAt,
  toggleTaskSpec,
} from './commands.ts';
export { appendText, opensAtTextStart, typeEarlyWords } from './early-words.ts';
export {
  editorTheme,
  editorThemeVariables,
  noteSurfaceStyle,
} from './editor-theme.ts';
export {
  codeLanguages,
  noteMarkdown,
  noteMarkdownExtensions,
  syntaxTokenNames,
} from './language.ts';
export { mathMarkdownExtension } from './math-syntax.ts';
export type { OutlineHeading } from './outline.ts';
export { outlineOf } from './outline.ts';
export { outlineOfSource } from './outline-source.ts';
export { markdownGrammarOn } from './grammar-gate.ts';
export type { PreviewBuild } from './live-preview.ts';
export {
  buildPreview,
  livePreview,
  previewStructureOf,
} from './live-preview.ts';
export type { PreviewRange } from './live-preview/canvas.ts';
export type { DelimiterPart } from './live-preview/delimiter-row.ts';
export {
  delimiterRowParts,
  tableAlignments,
} from './live-preview/delimiter-row.ts';
export type { PreviewNode } from './live-preview/structure.ts';
export { contentText, headingLevel } from './heading-text.ts';
export { taskLines } from './task-lines.ts';
export type {
  DiagramHandle,
  ImageOpenRequest,
  RichWidget,
  RichWidgetKind,
  RichWidgetResolvers,
  RichWidgetSet,
} from './widgets.ts';
export { isExternalImage } from './image-view.ts';
export {
  attachmentIdOf,
  buildRichWidgets,
  findRichRegions,
  richLimits,
  richWidgets,
  shouldPreserveAsSource,
} from './widgets.ts';
export {
  bindDocument,
  documentHolds,
  openBoundNote,
  type BoundNote,
  isRemoteChange,
  remoteWorkGate,
  type DocumentBinding,
  type RemoteWorkGate,
} from './document-binding.ts';

export {
  editorHistoryState,
  runHistoryAction,
  watchEditorHistory,
} from './history-controls.ts';
export type { EditorHistoryState, HistoryAction } from './history-controls.ts';

export { searchPanelClasses } from './search-panel.ts';

export {
  decodeNoteAwareness,
  decodeNoteSync,
  encodeNoteSync,
  mergeDocumentUpdates,
  updateActors,
} from '@tidynotebook/note-document';
export type { EditorShortcut } from './shortcuts.ts';
export { shortcuts } from './shortcuts.ts';
