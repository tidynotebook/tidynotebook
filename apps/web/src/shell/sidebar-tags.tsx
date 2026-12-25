import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { HashIcon, IconSlot, Inline, ListRow } from '@tidynotebook/ui';
import { useSession } from '../app/session.ts';
import { tagsTitle } from '../lib/tags-title.ts';
import { tagsAddress } from '../lib/tags-title.ts';
import {
  rowSpacerClassName,
  treeDisclosureSlotClassName,
  treeRowClassName,
  treeRowNameClassName,
} from '../lib/tree-row.ts';
import { useHasTags } from './tag-knowledge.ts';

/** The way to the tags, in a workspace that has some. */
export function SidebarTags({
  workspaceId,
  onNavigate,
}: {
  readonly workspaceId: string;
  readonly onNavigate: () => void;
}): ReactNode {
  const { pathname } = useLocation();
  const accountId = useSession().account?.accountId ?? null;
  const hasTags = useHasTags(accountId, workspaceId);
  const address = tagsAddress(workspaceId);
  const open = pathname === address;
  if (!hasTags && !open) return null;
  return (
    <ListRow
      as="div"
      density="tree"
      ownsTouchTarget
      className={treeRowClassName({
        wrapOnPhone: true,
        ownsTouchTarget: true,
        open,
      })}
    >
      <Inline gap={1} className="ui-sidebar-leading min-w-0 flex-1">
        <IconSlot
          className={`${rowSpacerClassName} ${treeDisclosureSlotClassName}`}
          aria-hidden="true"
        />
        <Inline
          as={Link}
          gap={2}
          className={`${treeRowNameClassName} min-w-0 flex-1 coarse:h-touch-target`}
          to={address}
          aria-current={open ? 'page' : undefined}
          onClick={onNavigate}
        >
          <span
            className="inline-flex shrink-0 items-center"
            aria-hidden="true"
          >
            <HashIcon />
          </span>
          <span className="min-w-0 flex-1 truncate">{tagsTitle}</span>
        </Inline>
      </Inline>
    </ListRow>
  );
}
