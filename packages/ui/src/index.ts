/**
 * Public entry point of the Tidy Notebook UI package.
 *
 * It owns the theme registry, appearance helpers, layout primitives,
 * accessible controls, the one recipe of a control, and one icon set on one
 * grid. It runs in the browser and imports nothing but React, so it stays out
 * of storage, sync, and network decisions.
 */
export type {
  Appearance,
  AppearanceChoice,
  DerivedPropertyName,
  SyntaxPropertyName,
  SyntaxTokens,
  Theme,
  ThemeFamily,
  ThemePropertyName,
  ThemeRoot,
  ThemeSource,
  ThemeTokens,
} from './themes/index.ts';
export {
  appearanceStorageKey,
  applyTheme,
  applyThemeToDocument,
  colourSchemeProperty,
  contrastRatio,
  defaultThemeFamilyId,
  defaultThemeFor,
  derivedPropertyName,
  derivedPropertyNames,
  derivedValue,
  dividerBlend,
  fillHoverShift,
  findTheme,
  findThemeFamily,
  mixHexColors,
  parseAppearanceChoice,
  parseHexColor,
  parseThemeFamilyId,
  relativeLuminance,
  resolveAppearance,
  scrollbarProperty,
  scrollbarValue,
  shiftAwayFrom,
  syntaxPropertyName,
  syntaxPropertyNames,
  textContrastMinimum,
  themeFamilies,
  themeFamilyStorageKey,
  themeFor,
  themeOfFamily,
  themeProperties,
  themePropertyName,
  themePropertyNames,
  themes,
  toneSurfaceBlend,
  uiContrastMinimum,
} from './themes/index.ts';
export { accents, themeAccent, withAccent } from './themes/accents.ts';
export { devicePaletteCss } from './device-palette.ts';
export type { ThemeProblem } from './theme-rules.ts';
export { themeColourLabels, themeProblems } from './theme-rules.ts';
export type {
  ThemeFileData,
  ThemeFileResult,
  ThemePalette,
} from './theme-file.ts';
export { importedFamilyPrefix } from './appearance.ts';
export {
  importedThemeFamily,
  readThemeFile,
  themeFileMaximumBytes,
  themeFileText,
  themeNameMaximumLength,
} from './theme-file.ts';
export type {
  ButtonSize,
  ButtonTone,
  ButtonVariant,
  EdgeMark,
  FrameEdge,
} from './control-classes.ts';
export {
  avatarClassName,
  badgeClassName,
  buttonClassName,
  checkboxClassNames,
  compactButtonVisualClassName,
  edgeControlClassName,
  fieldClassName,
  inlineFieldClassName,
  inlineFieldPlaceClassName,
  inlineTaskEditBleed,
  inlineTaskEditTarget,
  railBadgeClassName,
  sidebarViewClassName,
  taskBoxClassName,
  taskPickedDotClassName,
  taskCheckTargetClassName,
  taskMarkClassName,
  headerEndActionClassName,
  taskRowActionsClassName,
  taskRowEndClassName,
  taskPropertyRowClassName,
  focusOutline,
  focusOutlineInset,
  kbdClassName,
  menuSurfaceClassName,
  menuSurfaceStyle,
  menuSurfaceValues,
  rowClassName,
} from './control-classes.ts';
export {
  taskControlClassName,
  taskControlWordsClassName,
  taskControlSurface,
  taskBellIconClassName,
  taskDetailIconClassName,
  taskFactsClassName,
  taskFormClassNames,
  taskTitleMatchClasses,
} from './task-row-classes.ts';
export { taskStepClassNames } from './task-step-classes.ts';
export { controlStripClassName, tabClassName } from './strip-classes.ts';
export {
  bareFieldClassName,
  inlineTextAreaClassName,
} from './field-classes.ts';
export { selectClassName, textAreaClassName } from './form-field-classes.ts';
export {
  calendarDayClassName,
  weekDayClassName,
  calendarNoteMarkClassName,
} from './calendar-classes.ts';
export {
  meterAlmostFull,
  meterClassNames,
  meterFillPercent,
} from './meter-classes.ts';
export { defaultIconSize, iconAttributes, iconGrid } from './icon-grid.ts';
export type { GlyphPart } from './glyph-parts.ts';
export {
  arrowDownParts,
  arrowUpParts,
  checkParts,
  closeParts,
  copyParts,
  gripParts,
  plusParts,
} from './glyph-parts.ts';
export { glyph } from './glyph.ts';
export { codeFigureClassName } from './code-figure.ts';
export type { CopyControlWords, CopyState } from './copy-action.ts';
export { copiedForMs, copyCodeWords, copyControlWords } from './copy-action.ts';
export type { SelectOption } from './fields.tsx';
export {
  Badge,
  Button,
  CollapsibleSection,
  DisclosureRow,
  TextField,
} from './controls.tsx';
export { PasswordField } from './password-field.tsx';
export {
  ReadOnlyField,
  SelectField,
  StatusRegion,
  TextAreaField,
} from './fields.tsx';
export { Checkbox } from './choice-controls.tsx';
export { Meter } from './meter.tsx';
export type { LoadingShape } from './loading.tsx';
export { LoadingState } from './loading.tsx';
export {
  Card,
  EmptyState,
  ListRow,
  PageBackProvider,
  PageHeader,
  PageRegion,
} from './layout.tsx';
export { pageGutter } from './public-layout.ts';
export { Page } from './page.tsx';
export { installTooltips } from './tooltip.ts';
export {
  focusRingShows,
  showFocusRing,
  hasVisibleFocus,
  trackFocusInput,
} from './focus-input.ts';
export { observeInlineMathScroll } from './inline-math-scroll.ts';
export type { PageSection } from './layout-classes.ts';
export {
  checkoutFrameClassName,
  pageColumnClassName,
  pageGroupLabelClassName,
  pageListClassName,
  pageRowClassName,
  pageSideClassName,
} from './layout-classes.ts';
export {
  transitionAction,
  transitionPanel,
  transitionPanelScrim,
  transitionRaise,
  transitionSheet,
  transitionSheetScrim,
  transitionSurface,
} from './motion.ts';
export {
  CommandFooter,
  CommandFrame,
  CommandGroupLabel,
  CommandHeader,
  CommandList,
  CommandMessage,
  CommandResults,
} from './command-layout.tsx';
export { commandLayoutClasses } from './command-layout-classes.ts';
export { useCommandSheet } from './use-command-sheet.ts';
export type { DialogWidth } from './dialog.tsx';
export { DialogBodyHead } from './dialog-body-head.tsx';
export {
  dialogFooterClassName,
  dialogPanelClassName,
  dialogRootClassName,
  dialogTitleClassName,
  type DialogAlign,
} from './dialog-classes.ts';
export {
  Dialog,
  DialogBody,
  DialogFooter,
  FixedDialogLayout,
  DialogHeaderAction,
} from './dialog.tsx';
export { DialogHeaderActionsContext } from './dialog-layout-context.ts';
export type { MenuAlign, MenuAnchor } from './menu.tsx';
export type { MenuItem } from './menu-row.tsx';
export { isComposingKey } from './composition.ts';
export type { MenuSearch } from './menu-search.ts';
export { overlaySpace, readOverlayColumn } from './overlay-position.ts';
export type { ScreenArea, VisualViewportBox } from './visible-area.ts';
export {
  followVisibleArea,
  readVisibleArea,
  visibleArea,
} from './visible-area.ts';
export { AnchoredMenu, Menu } from './menu.tsx';
export { ChoiceRow, MenuInformation } from './menu-choice.tsx';
export type { NoticeTone } from './notice.tsx';
export { Notice } from './notice.tsx';
export { NoteToolRow } from './note-tool-row.tsx';
export { Toast, ToastStack } from './toast.tsx';
export type { IconProps } from './icons.tsx';
export {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  BoldIcon,
  CodeIcon,
  FilterIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  HighlightIcon,
  ItalicIcon,
  OrderedListIcon,
  PrintIcon,
  QuoteIcon,
  ShareIcon,
  StrikethroughIcon,
  TableIcon,
  TemplateIcon,
  UploadIcon,
} from './text-icons.tsx';
export {
  AlertCircleIcon,
  AppMarkIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  BellIcon,
  RepeatIcon,
  BulletListIcon,
  CalendarDayIcon,
  CalendarIcon,
  CheckIcon,
  CheckCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsUpDownIcon,
  DisclosureIcon,
  CloseIcon,
  CollapseAllIcon,
  ComputerIcon,
  ClipboardIcon,
  CopyIcon,
  DownloadIcon,
  ExpandAllIcon,
  MailIcon,
  FileTextIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  HashIcon,
  HistoryIcon,
  InfoIcon,
  KeyIcon,
  KeyboardIcon,
  LinkIcon,
  MenuIcon,
  MoonIcon,
  MoreIcon,
  MoveIcon,
  PanelLeftIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SignOutIcon,
  SortIcon,
  StarIcon,
  SunIcon,
  TaskListIcon,
  TrashIcon,
  UsersIcon,
  PersonIcon,
  WorkspaceIcon,
} from './icons.tsx';
export {
  ChevronDownIcon,
  CloudOffIcon,
  ExternalLinkIcon,
  FlagIcon,
  MinusIcon,
  PaletteIcon,
  ZoomInIcon,
  ZoomOutIcon,
  EyeIcon,
  EyeOffIcon,
} from './page-icons.tsx';

export { publicLayout } from './public-layout.ts';

export { PublicFooter } from './public-footer-react.ts';
export {
  hostedFooterColumns,
  installationFooterColumns,
  renderPublicFooter,
} from './public-footer.ts';
export type {
  FooterColumn,
  FooterLink,
  PublicFooterOptions,
} from './public-footer.ts';

export { HistoryButton } from './history-button.tsx';
export {
  historyButtonClassName,
  historyButtonName,
  historyButtonVisualClassName,
} from './history-classes.ts';
export { UndoIcon, RedoIcon } from './page-icons.tsx';
export { SectionAddAction } from './fields.tsx';
export { Segment, SegmentedControl, Switch } from './choice-controls.tsx';

export { FieldPopover } from './field-popover.tsx';

export { holdTyping, type HeldTyping } from './held-typing.ts';
export { useCloseOnBack } from './close-on-back.ts';
export { lockPageScroll } from './page-scroll-lock.ts';
export { isZoomed } from './visible-area.ts';
export { isTouchInput, typeInFocusedField } from './input-focus.ts';

export { textRoleClasses } from './typography.ts';

export { DialogClose, PhoneSheetHeader } from './phone-sheet.tsx';
export {
  followSideSheetViewport,
  revealFocusedField,
} from './phone-sheet-viewport.ts';
export {
  openOptionsSheet,
  type OptionsSheetEvents,
} from './open-options-sheet.ts';

export { chevronDownParts, moreParts, replaceParts } from './glyph-parts.ts';
export { ReplaceIcon } from './text-icons.tsx';
export {
  TableRowAddIcon,
  TableRowRemoveIcon,
  TableRemoveIcon,
  TableColumnAddIcon,
  TableColumnRemoveIcon,
} from './table-icons.tsx';

export { panelMotion, shiftOf } from './motion.ts';

export { WrapText } from './inline-text.tsx';
export { MetaFacts } from './meta-facts.tsx';

export { Region, type ScrollEdges } from './scroll-region.tsx';
export { fixedRegionClasses } from './scroll-classes.ts';
export { observeScrollEdges } from './observe-scroll-edges.ts';

export { SettingsSurface, SettingsRowActions } from './settings-layout.tsx';
export { CardPart, CardPartDivider } from './card-part.tsx';
export { SettingsDescription } from './settings-description.tsx';
export {
  settingsContentClassName,
  useSettingsSurface,
} from './settings-surface.ts';
export {
  Stack,
  Inline,
  Inset,
  Divider,
  Panel,
  Toolbar,
} from './primitives.tsx';
export { ActionGroup, CanvasImage, Grid } from './page-primitives.tsx';
export { StatusLine } from './status-line.tsx';
export {
  spaceClasses,
  insetClasses,
  type Space,
  type SpaceValue,
  type DensityValue,
} from './space-classes.ts';
export { IconButton, type IconButtonSize } from './icon-button.tsx';
export { PriorityLabel, PriorityMark } from './priority-mark.tsx';
export { FieldValue, IconSlot, Rail } from './primitives.tsx';
export { usePhonePicker } from './use-phone-picker.ts';
export { listRowClasses, type RowDensity } from './list-row-classes.ts';
export { type RowTrailing } from './layout.tsx';
export { useToolbarOverflow } from './toolbar-overflow.ts';
export { PanelHeader } from './primitives.tsx';
export { SectionHeading, Pill } from './section-heading.tsx';

export { Field } from './controls.tsx';
export { SwitchRow } from './choice-controls.tsx';
export {
  ContentHeader,
  HeaderTitle,
  HeaderSlot,
  ContentGroups,
} from './content-header.tsx';
export {
  IdentityMark,
  TileSelectedBadge,
  PresenceAvatar,
  PresenceDots,
} from './identity.tsx';
export type { MarkTone } from './identity-classes.ts';
export { ColourPicker } from './colour-picker.tsx';
export { useMarkColour } from './use-mark-colour.ts';
export { PresenceAvatarStack } from './presence-avatar-stack.tsx';
export { PreviewBlock } from './preview-block.tsx';
export { PreviewSurface } from './preview-surface.tsx';
export { Dialog as Sheet } from './dialog.tsx';

export * from './frame-classes.ts';
export * from './note-classes.ts';
export * from './format-toolbar-classes.ts';
export { ApplicationContent, FrameNotices } from './application-content.tsx';
export { NavigationHeading } from './navigation-heading.tsx';
export { FieldPopover as Popover } from './field-popover.tsx';
export { Viewport } from './primitives.tsx';
export { FieldButton } from './fields.tsx';
export { ThemePreview, ThemeFamilyGrid } from './theme-preview.tsx';
export { tileClassName } from './choice-tile-classes.ts';
export { AccentTile, ColourInput, TypefaceTile } from './choice-tile.tsx';
export { Stepper } from './stepper.tsx';
export { FieldGroup } from './fields.tsx';
export { fieldLabelClassName } from './control-classes.ts';
export { Form } from './form.tsx';
export { FieldNote } from './field-note.tsx';
export { FormProblem } from './form-problem.tsx';
export { useValidationFocus } from './validation-focus.ts';
export { SettingTextRow } from './setting-text-row.tsx';

export { deferredDialog } from './deferred-dialog.tsx';
export { withDialogHelper } from './use-dialog-place.ts';
export { DialogSequence } from './dialog-sequence.tsx';
export { DialogLoading } from './dialog-loading.tsx';
export { SettingsLoading } from './settings-loading.tsx';

export {
  observeElementScrollEdges,
  observeHorizontalScrollEdges,
} from './native-scroll-edges.ts';
export { horizontalScrollFadeClassName } from './scroll-fade-classes.ts';
export { horizontalScrollEdges } from './scroll-edges.ts';

export { ScrollCueRegion } from './scroll-cue-region.tsx';
export {
  editorSearchClasses,
  countedFieldClassName,
} from './editor-search-classes.ts';

export { diagramBlockClasses } from './diagram-classes.ts';

export { FrameSide } from './frame-side.tsx';
export { FrameSideTarget } from './frame-side-context.ts';
export {
  frameSideClass,
  frameSideSheetClass,
  frameSidebarClass,
} from './frame-classes.ts';

export { frameEdgeHover } from './motion.ts';
export { Picker } from './picker.tsx';
export { noteElementLook, noteFileLook } from './note-file-classes.ts';
