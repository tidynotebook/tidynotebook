/**
 * The tags of a workspace, and the notes with one tag.
 *
 * Both views read the notes of this device, so they open with no connection.
 * The part of the address after `#` names the tag. A tag also lists the notes
 * of the tags below it.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { readTag, tagKey } from '@tidynotebook/markdown';
import type { TagNotes } from '@tidynotebook/sync';
import {
  Button,
  ChevronLeftIcon,
  EmptyState,
  HashIcon,
  IconButton,
  LoadingState,
  Notice,
  Page,
  PageBackProvider,
  PageHeader,
  SectionHeading,
  Stack,
  rowClassName,
} from '@tidynotebook/ui';
import { findTag } from '../../lib/find-tag.ts';
import { groupNotesByRecency } from '../../lib/note-groups.ts';
import type { NoteSummary } from '../../lib/note-list.ts';
import { noteGroupSections } from '../../lib/note-group-sections.ts';
import { noteCount } from '../../lib/note-count.ts';
import {
  hasNoTags,
  missingNotes,
  missingNotesText,
  tagAbove,
  tagAddress,
  tagTextOfHash,
  tagsBelow,
} from '../../lib/tags.ts';
import { isOpen, namesTag } from '../../lib/tag-rename.ts';
import { tagsAddress, tagsTitle } from '../../lib/tags-title.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { useFiles } from '../../shell/files-context.ts';
import { useNow } from '../../shell/now.ts';
import { useKeptOffset } from '../notes/kept-offset.ts';
import { NoteGroups } from '../notes/note-groups.tsx';
import { PageRows } from '../notes/page-rows.tsx';
import { RenameTagDialog } from './rename-tag-dialog.tsx';
import { RecentRenames, RenameStatus } from './tag-renames.tsx';
import { useDeviceTags, type TagsState } from './use-device-tags.ts';
import { useTagRenames, type TagRenames } from './use-tag-renames.ts';

/** The key of each tag, or `null` while the device did not read all notes. */
const allKeys = (state: TagsState): readonly string[] | null =>
  state.kind === 'ready' && state.complete
    ? state.tags.map(({ key }) => key)
    : null;

/** Tags with their counts. A tag below another shows the way to it quietly. */
function TagRows({
  tags,
  workspaceId,
}: {
  readonly tags: readonly TagNotes[];
  readonly workspaceId: string;
}): ReactNode {
  const keys = useMemo(() => tags.map((tag) => tag.key), [tags]);
  return (
    <PageRows
      keys={keys}
      row={(index) => {
        const tag = tags[index];
        if (tag === undefined) return null;
        const above = tag.name.slice(0, tag.name.lastIndexOf('/') + 1);
        return (
          <Link
            className={rowClassName({
              density: 'pageLink',
              inset: false,
              contentEdge: true,
              className: 'ui-list-row min-w-0 flex-1',
            })}
            to={tagAddress(workspaceId, tag.key)}
            aria-label={`${tag.name}, ${noteCount(tag.fileIds.length)}`}
          >
            <span
              className="inline-flex shrink-0 items-center text-muted"
              aria-hidden="true"
            >
              <HashIcon />
            </span>
            <span className="min-w-0 flex-1 truncate text-body text-strong">
              {above === '' ? null : (
                <span className="text-muted">{above}</span>
              )}
              {tag.name.slice(above.length)}
            </span>
            <span className="shrink-0 text-secondary text-muted">
              {tag.fileIds.length.toLocaleString('en')}
            </span>
          </Link>
        );
      }}
    />
  );
}

/** What a person must know when the list can lack a note. */
function TagsStatus({
  state,
  notes,
}: {
  readonly state: TagsState;
  readonly notes: readonly NoteSummary[];
}): ReactNode {
  if (state.kind === 'reading')
    return <LoadingState shape="list" rows={5} label="Loading tags" />;
  if (state.kind === 'failed')
    return (
      <Notice tone="problem" message="The tags did not load.">
        <Button variant="secondary" size="compact" onClick={state.retry}>
          Try again
        </Button>
      </Notice>
    );
  const missing = missingNotesText(missingNotes(notes, state.holds));
  const text = state.complete ? missing : 'Reading your notes…';
  return text === null ? null : (
    <p className="text-secondary text-muted" role="status">
      {text}
    </p>
  );
}

function AllTags({
  state,
  renames,
  workspaceId,
}: {
  readonly state: TagsState;
  readonly renames: TagRenames;
  readonly workspaceId: string;
}): ReactNode {
  const { notes, loading } = useFiles();
  useDocumentTitle(tagsTitle);
  const tags = state.kind === 'ready' ? state.tags : [];
  const keepOffset = useKeptOffset(`${workspaceId}#`, state.kind === 'ready');
  return (
    <Page
      emptyState={
        state.kind === 'ready' &&
        state.complete &&
        !loading &&
        hasNoTags(tags.length, missingNotes(notes, state.holds)) ? (
          <EmptyState
            icon={<HashIcon size={20} />}
            title="No tags yet"
            description="Write # and a word in a note, for example #recipe. The tag then shows here with all its notes."
          />
        ) : null
      }
    >
      <Stack gap={4} as="div" ref={keepOffset}>
        <PageHeader title={tagsTitle} />
        <RecentRenames
          renames={renames}
          workspaceId={workspaceId}
          tags={allKeys(state)}
        />
        <TagsStatus state={state} notes={notes} />
        {tags.length === 0 ? null : (
          <TagRows tags={tags} workspaceId={workspaceId} />
        )}
      </Stack>
    </Page>
  );
}

function OneTag({
  text,
  state,
  renames,
  workspaceId,
}: {
  readonly text: string;
  readonly state: TagsState;
  readonly renames: TagRenames;
  readonly workspaceId: string;
}): ReactNode {
  const { notes, loading, shown } = useFiles();
  const now = useNow();
  const key = tagKey(text);
  const tags = state.kind === 'ready' ? state.tags : null;
  const tag = tags === null ? undefined : findTag(tags, text);
  const name = `#${tag?.name ?? text}`;
  useDocumentTitle(name);
  const groups = useMemo(() => {
    const tagged = new Set(tag?.fileIds);
    return groupNotesByRecency(
      notes.filter((note) => tagged.has(note.fileId)),
      now,
    );
  }, [notes, now, tag]);
  const below = useMemo(
    () => (tag === undefined ? [] : tagsBelow(tags ?? [], tag.key)),
    [tags, tag],
  );
  const ready = state.kind === 'ready' && shown;
  const keepOffset = useKeptOffset(`${workspaceId}#${key}`, ready);
  const above = tagAbove(key);
  const [renaming, setRenaming] = useState(false);
  const rename = renames.renames?.find(
    (one) =>
      namesTag(one, key) && (isOpen(one) || renames.mine.has(one.renameId)),
  );
  return (
    <PageBackProvider
      value={
        <IconButton
          size="header"
          glyph={<ChevronLeftIcon />}
          label={above === null ? 'Back to all tags' : `Back to #${above}`}
          render={(props) => (
            <Link
              {...props}
              to={
                above === null
                  ? tagsAddress(workspaceId)
                  : tagAddress(workspaceId, above)
              }
            />
          )}
        />
      }
    >
      <Page
        sections={groups.length === 0 ? undefined : noteGroupSections(groups)}
      >
        <Stack gap={4} as="div" ref={keepOffset}>
          <PageHeader
            title={name}
            description={
              tag === undefined ? undefined : noteCount(tag.fileIds.length)
            }
            actions={
              tag === undefined ||
              !renames.mayRename ||
              renames.open !== undefined ? undefined : (
                <Button
                  variant="secondary"
                  size="compact"
                  onClick={() => setRenaming(true)}
                >
                  Rename tag
                </Button>
              )
            }
          />
          {rename === undefined ? null : (
            <RenameStatus
              rename={rename}
              renames={renames}
              workspaceId={workspaceId}
              tags={allKeys(state)}
              takesFocus={!renaming && tagKey(rename.to) === key}
            />
          )}
          <TagsStatus state={state} notes={notes} />
          {ready &&
          state.complete &&
          !loading &&
          tag === undefined &&
          rename === undefined ? (
            <EmptyState
              icon={<HashIcon size={20} />}
              title="No notes with this tag"
              description={
                readTag(text) === null
                  ? undefined
                  : `Write ${name} in a note, and the note shows here.`
              }
            />
          ) : null}
          {below.length === 0 ? null : (
            <Stack
              as="section"
              gap={2}
              className="ui-section"
              aria-labelledby="tags-below"
            >
              <SectionHeading id="tags-below" label="Tags below this one" />
              <TagRows tags={below} workspaceId={workspaceId} />
            </Stack>
          )}
          <NoteGroups groups={groups} workspaceId={workspaceId} now={now} />
        </Stack>
      </Page>
      {renaming && tag !== undefined ? (
        <RenameTagDialog
          from={tag.name}
          renames={renames}
          workspaceId={workspaceId}
          onClose={() => setRenaming(false)}
        />
      ) : null}
    </PageBackProvider>
  );
}

/** The tags of the open workspace, or the notes with the tag of the address. */
export function TagsView(): ReactNode {
  const { workspaceId = '' } = useParams();
  const { hash } = useLocation();
  const text = tagTextOfHash(hash);
  const state = useDeviceTags(workspaceId);
  const renames = useTagRenames(workspaceId);
  return text === null ? (
    <AllTags state={state} renames={renames} workspaceId={workspaceId} />
  ) : (
    <OneTag
      key={text}
      text={text}
      state={state}
      renames={renames}
      workspaceId={workspaceId}
    />
  );
}
