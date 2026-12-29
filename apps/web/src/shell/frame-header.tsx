import { useRef, type ReactNode } from 'react';
import {
  Button,
  fixedRegionClasses,
  IconButton,
  Inline,
  MenuIcon,
  pageGutter,
  PanelLeftIcon,
  SearchIcon,
} from '@tidynotebook/ui';
import { breadcrumbParts, leafOf, parentPartOf } from '../lib/breadcrumb.ts';
import { baseNameOf, displayNoteName } from '../lib/note-name.ts';
import { AccountMenu } from './account-menu.tsx';
import { Breadcrumb } from './breadcrumb.tsx';
import { FreshnessBadge } from './freshness-badge.tsx';
import { HeaderSlot } from './header-slot.tsx';
import { KeyHint } from './key-hint.tsx';
import { pageTitles } from './page-titles.ts';
import type { ShellFrameModel } from './use-shell-frame.ts';

/** The key line that opens the palette, as the shortcut table writes it. */
const paletteKeys = 'Cmd or Ctrl + P';

/**
 * The way to the open page. The breadcrumb names the way, and the heading of
 * the page names the page. The route table names the page, the open note gives
 * its name and its folders, and the page above is a part of its own when the
 * workspace part does not already name it.
 */
function trailOf({
  workspaceId,
  openWorkspace,
  openNotePath,
  page,
  fileId,
}: ShellFrameModel) {
  const noteName =
    openNotePath === null ? null : displayNoteName(baseNameOf(openNotePath));
  return breadcrumbParts({
    workspaceId,
    workspaceName: openWorkspace?.name ?? '',
    notePath: openNotePath,
    leaf: leafOf(page, noteName),
    parent: parentPartOf(page, {
      workspaceId,
      fileId,
      noteName,
      titles: pageTitles,
    }),
  });
}

/**
 * The one row at the top of the frame.
 *
 * The gap is one step on a phone and the cluster step from the medium width
 * up. A phone header carries the drawer toggle, the name of the note, the note
 * menu, Search and the account. Each icon-only control is compact: it keeps its
 * touch target and draws the smaller mark that every other control of the
 * product draws.
 */
export function FrameHeader({
  frame,
}: {
  readonly frame: ShellFrameModel;
}): ReactNode {
  const { geometry, side, sidebar, folders, palette } = frame;
  const { collapsed } = sidebar.size;
  const searchButton = useRef<HTMLButtonElement | null>(null);
  return (
    <Inline
      as="header"
      inert={sidebar.modal || side.sheetOpen}
      data-scroll-edge="above"
      data-edge-always=""
      gap={{ fine: 2, coarse: 1 }}
      className={`z-30 flex h-frame-header shrink-0 items-center ${fixedRegionClasses('bottom')} bg-surface  ${pageGutter}`}
    >
      <IconButton
        size="header"
        buttonRef={sidebar.phoneButton}
        variant="ghost"
        slotClassName={geometry.drawer ? '' : 'md:hidden'}
        label="Open navigation"
        glyph={<MenuIcon />}
        ariaControls="notes-sidebar"
        ariaExpanded={sidebar.drawerOpen}
        onClick={() => sidebar.toggleDrawer(sidebar.phoneButton.current)}
      />
      {!geometry.drawer && (
        <IconButton
          size="header"
          buttonRef={sidebar.desktopButton}
          variant="ghost"
          slotClassName="max-md:hidden"
          label={collapsed ? 'Show the sidebar' : 'Hide the sidebar'}
          tooltip={collapsed ? 'Show sidebar' : 'Hide sidebar'}
          glyph={<PanelLeftIcon />}
          ariaControls="notes-sidebar"
          ariaExpanded={!collapsed}
          onClick={sidebar.toggle}
        />
      )}
      <Breadcrumb
        parts={trailOf(frame)}
        onSelectFolder={(folder) => {
          folders.openFolder(folder);
          folders.select(folder);
        }}
      />
      <FreshnessBadge markOnPhone={frame.page === 'note'} />
      <HeaderSlot className="shrink-0 empty:hidden" />
      {/* Only some pages have a side panel. Its button stands before the ones
          of every page, so those keep their place. */}
      {side.available && (
        <IconButton
          size="header"
          buttonRef={side.button}
          variant="ghost"
          glyph={<PanelLeftIcon className="rotate-180" />}
          label={side.visible ? 'Hide the side panel' : 'Show the side panel'}
          tooltip={side.visible ? 'Hide side panel' : 'Show side panel'}
          ariaControls="frame-side"
          ariaExpanded={side.visible}
          onClick={() => side.toggle(side.button.current)}
        />
      )}
      <Button
        variant="ghost"
        size="compact"
        optical
        hideTextOnPhone
        icon={<SearchIcon />}
        label="Search"
        buttonRef={searchButton}
        onClick={() => {
          searchButton.current?.focus({ preventScroll: true });
          palette.request();
        }}
      >
        <Inline gap={2}>
          <span className="max-md:hidden">Search</span>
          <span className="max-lg:hidden">
            <KeyHint keys={paletteKeys} />
          </span>
        </Inline>
      </Button>
      <AccountMenu
        portal={frame.portal}
        openSettings={frame.openSettings}
        openShortcuts={frame.shortcuts.request}
        signOut={frame.signOut.start}
        isSigningOut={frame.signOut.busy}
      />
    </Inline>
  );
}
