/**
 * The glyph of every action of the application.
 *
 * The palette, the tools of the text and the menu of an open note show glyphs
 * that the frame does not. No start module imports this module, so the start
 * does not download them.
 */
import type { ReactNode } from 'react';
import {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  BoldIcon,
  BulletListIcon,
  CalendarDayIcon,
  ClipboardIcon,
  CodeIcon,
  FilterIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  HighlightIcon,
  ItalicIcon,
  LinkIcon,
  OrderedListIcon,
  PanelLeftIcon,
  PrintIcon,
  QuoteIcon,
  ShareIcon,
  StrikethroughIcon,
  TableColumnAddIcon,
  TableColumnRemoveIcon,
  TableIcon,
  TableRemoveIcon,
  TableRowAddIcon,
  TableRowRemoveIcon,
  TaskListIcon,
  TemplateIcon,
  UploadIcon,
  UsersIcon,
  WorkspaceIcon,
  type IconProps,
} from '@tidynotebook/ui';
import type { ActionIconName } from '../lib/palette-items.ts';
import { frameIcons } from './action-icons.tsx';

/** The glyph of each action name. */
const everyIcon: Readonly<
  Record<ActionIconName, (props: IconProps) => ReactNode>
> = {
  ...frameIcons,
  'align-center': AlignCenterIcon,
  'align-left': AlignLeftIcon,
  'align-right': AlignRightIcon,
  bold: BoldIcon,
  'bullet-list': BulletListIcon,
  'copy-markdown': ClipboardIcon,
  filter: FilterIcon,
  print: PrintIcon,
  'heading-one': Heading1Icon,
  'heading-three': Heading3Icon,
  'heading-two': Heading2Icon,
  image: UploadIcon,
  'inline-code': CodeIcon,
  'insert-link': LinkIcon,
  italic: ItalicIcon,
  'move-left': ArrowLeftIcon,
  'move-right': ArrowRightIcon,
  'ordered-list': OrderedListIcon,
  'published-links': LinkIcon,
  share: ShareIcon,
  accounts: UsersIcon,
  quote: QuoteIcon,
  sidebar: PanelLeftIcon,
  strikethrough: StrikethroughIcon,
  highlight: HighlightIcon,
  table: TableIcon,
  'table-add-column': TableColumnAddIcon,
  'table-add-row': TableRowAddIcon,
  'table-remove-column': TableColumnRemoveIcon,
  'table-remove-row': TableRowRemoveIcon,
  'table-remove': TableRemoveIcon,
  'task-list': TaskListIcon,
  template: TemplateIcon,
  today: CalendarDayIcon,
  'previous-day': ArrowLeftIcon,
  'next-day': ArrowRightIcon,
  workspace: WorkspaceIcon,
};

/** The glyph of one action, at the size of a control and a row. */
export function everyActionIcon(
  name: ActionIconName,
  size?: IconProps['size'],
): ReactNode {
  const Icon = everyIcon[name];
  return <Icon size={size} />;
}
