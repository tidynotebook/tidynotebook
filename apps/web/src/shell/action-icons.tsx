/**
 * The glyphs of the actions that the frame shows.
 *
 * An action carries the same icon wherever a person meets it: on a sidebar
 * row, on a menu row and on a row of the command palette. That is one fact,
 * so it is written once and read everywhere, and a new surface for an action
 * cannot draw a second mark for it.
 *
 * `lib/palette-items.ts` names the glyphs, because a palette action is data
 * and a name is not JSX. This module turns one name into the element, and the
 * record is total by its type, so a new name fails the typecheck until it has
 * a glyph. The start holds only this record. `every-action-icon.tsx` adds the
 * glyphs of the palette and of an open note, which load later.
 */
import type { ReactNode } from 'react';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ClipboardIcon,
  CollapseAllIcon,
  ComputerIcon,
  CopyIcon,
  DownloadIcon,
  ExpandAllIcon,
  FileTextIcon,
  FolderPlusIcon,
  HistoryIcon,
  KeyIcon,
  KeyboardIcon,
  LinkIcon,
  MoonIcon,
  MoveIcon,
  PencilIcon,
  PlusIcon,
  SettingsIcon,
  SignOutIcon,
  SortIcon,
  StarIcon,
  SunIcon,
  TrashIcon,
  type IconProps,
} from '@tidynotebook/ui';
import type { FrameIconName } from '../lib/palette-items.ts';

/** The glyph of each action name of the frame. */
export const frameIcons: Readonly<
  Record<FrameIconName, (props: IconProps) => ReactNode>
> = {
  'app-access': KeyIcon,
  'collapse-all': CollapseAllIcon,
  'copy-link': ClipboardIcon,
  delete: TrashIcon,
  duplicate: CopyIcon,
  'expand-all': ExpandAllIcon,
  export: DownloadIcon,
  history: HistoryIcon,
  favourite: StarIcon,
  keyboard: KeyboardIcon,
  move: MoveIcon,
  'move-down': ArrowDownIcon,
  'move-to-trash': TrashIcon,
  'move-up': ArrowUpIcon,
  'new-folder': FolderPlusIcon,
  'new-note': PlusIcon,
  'new-workspace': PlusIcon,
  open: FileTextIcon,
  publish: LinkIcon,
  rename: PencilIcon,
  settings: SettingsIcon,
  'sign-out': SignOutIcon,
  sort: SortIcon,
  'theme-dark': MoonIcon,
  'theme-light': SunIcon,
  'theme-system': ComputerIcon,
  trash: TrashIcon,
};

/** The glyph of one action, at the size of a control and a row. */
export function actionIcon(
  name: FrameIconName,
  size?: IconProps['size'],
): ReactNode {
  const Icon = frameIcons[name];
  return <Icon size={size} />;
}
