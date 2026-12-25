import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  FileTextIcon,
  SectionHeading,
  Stack,
  rowClassName,
} from '@tidynotebook/ui';
import type { NoteGroup } from '../../lib/note-groups.ts';
import type { NoteSummary } from '../../lib/note-list.ts';
import { noteRowMeta } from '../../lib/note-row.ts';
import { noteGroupHeadingId } from '../../lib/note-group-sections.ts';
import {
  preloadNoteOnFocus,
  preloadNoteOnPointer,
} from '../../note-modules.ts';
import { PageRows } from './page-rows.tsx';

/**
 * The rows of one time band.
 *
 * The list item stays a list item and the router link fills it, the shape
 * that `ListRow` renders for a plain address. This row needs the router and
 * not the platform, so it reads the row recipe directly.
 */
function NoteGroupList({
  notes,
  workspaceId,
  now,
}: {
  readonly notes: readonly NoteSummary[];
  readonly workspaceId: string;
  readonly now: number;
}): ReactNode {
  const keys = useMemo(() => notes.map((note) => note.fileId), [notes]);
  return (
    <PageRows
      keys={keys}
      row={(index) => {
        const note = notes[index];
        if (note === undefined) return null;
        const meta = noteRowMeta(note.path, note.updatedAt, now);
        return (
          <Link
            className={rowClassName({
              density: 'pageLink',
              inset: false,
              contentEdge: true,
              className: 'ui-list-row min-w-0 flex-1',
            })}
            to={`/w/${workspaceId}/notes/${note.fileId}`}
            onFocus={preloadNoteOnFocus}
            onPointerEnter={preloadNoteOnPointer}
            aria-label={
              meta.folder === null
                ? meta.name
                : `${meta.name}, in ${meta.folder}`
            }
          >
            <span
              className="inline-flex shrink-0 items-center text-muted"
              aria-hidden="true"
            >
              <FileTextIcon />
            </span>
            <span className="min-w-0 flex-1 truncate text-body text-strong">
              {meta.name}
              {meta.folder === null ? null : (
                <span className="align-top text-secondary text-muted">
                  {' '}
                  · {meta.folder}
                </span>
              )}
            </span>
            <span className="shrink-0 text-secondary text-muted">
              {meta.when}
            </span>
          </Link>
        );
      }}
    />
  );
}

/** Notes in time bands, each under its quiet heading. */
export function NoteGroups({
  groups,
  workspaceId,
  now,
}: {
  readonly groups: readonly NoteGroup[];
  readonly workspaceId: string;
  readonly now: number;
}): ReactNode {
  return (
    <Stack gap={{ fine: 6, coarse: 4 }}>
      {groups.map((group) => (
        <Stack
          as="section"
          gap={2}
          className="ui-section"
          key={group.label}
          aria-labelledby={noteGroupHeadingId(group.label)}
        >
          <SectionHeading
            id={noteGroupHeadingId(group.label)}
            label={group.label}
          />
          <NoteGroupList
            notes={group.notes}
            workspaceId={workspaceId}
            now={now}
          />
        </Stack>
      ))}
    </Stack>
  );
}
