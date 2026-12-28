/**
 * The note outline and inbound links share one side region.
 *
 * The region takes no width from the note text. It appears only from the extra
 * large width up, where the measure and the region both fit, so a note on a
 * laptop keeps its full measure.
 */
import {
  lazy,
  Suspense,
  useCallback,
  useContext,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { useWorkspaceRole } from '../../app/workspace.ts';
import {
  CollapsibleSection,
  FrameSide,
  FrameSideTarget,
  Inset,
  Panel,
} from '@tidynotebook/ui';
import { OutlinePanel } from './outline.tsx';
import { Backlinks } from './backlinks.tsx';
import { NoteWordCount } from './note-word-count.tsx';
import { NoteTasksLoading } from '../tasks/note-tasks-loading.tsx';
import {
  noteOutlineScrollClassName,
  noteSideRegionClassName,
} from '../../lib/note-column.ts';

const RelatedNotes = lazy(async () => ({
  default: (await import('./related-notes.tsx')).RelatedNotes,
}));

/** The account that asked for related notes last in this session. */
let relatedWantedBy: string | null = null;

/** The related notes, which load only after a press. */
function RelatedPlace(props: ComponentProps<typeof RelatedNotes>): ReactNode {
  const [open, setOpen] = useState(relatedWantedBy === props.accountId);
  return (
    <CollapsibleSection
      id="notes-related"
      title="Related notes"
      open={open}
      onToggle={(next) => {
        relatedWantedBy = next ? props.accountId : null;
        setOpen(next);
      }}
    >
      <Suspense fallback={null}>
        <RelatedNotes {...props} />
      </Suspense>
    </CollapsibleSection>
  );
}

const NoteTasks = lazy(async () => ({
  default: (await import('../tasks/note-tasks.tsx')).NoteTasks,
}));

/** Whether a note of this session showed its links already. */
let linksReadBefore = false;

export function NoteSide({
  store,
  accountId,
  workspaceId,
  fileId,
  text,
  restoring,
}: {
  readonly store: LocalStore;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
  readonly text: string;
  /** Whether the server does not have the restore of the note yet. */
  readonly restoring: boolean;
}): ReactNode {
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [tasksOpen, setTasksOpen] = useState(true);
  const [backlinksOpen, setBacklinksOpen] = useState(true);
  const { visible = false } = useContext(FrameSideTarget);
  const readOnly = useWorkspaceRole(workspaceId) === 'viewer';
  // A list that arrives pushes what stands below it, so that shows with it.
  // The next note already knows the tasks, and its links mostly fit the place.
  const [tasksRead, setTasksRead] = useState(false);
  const [linksRead, setLinksRead] = useState(linksReadBefore);
  const showTasks = useCallback(() => setTasksRead(true), []);
  const showLinks = useCallback(() => {
    linksReadBefore = true;
    setLinksRead(true);
  }, []);
  return (
    <FrameSide>
      <Panel
        as="aside"
        className={noteSideRegionClassName()}
        aria-label="Note outline, tasks and inbound links"
      >
        <NoteWordCount initialText={text} />
        <div className={noteOutlineScrollClassName()}>
          <OutlinePanel
            text={text}
            open={outlineOpen}
            onToggle={setOutlineOpen}
          />
        </div>
        <Inset as="div" className="max-h-2/5 shrink-0 overflow-y-auto">
          <CollapsibleSection
            id="notes-tasks"
            title="Tasks"
            open={tasksOpen}
            onToggle={setTasksOpen}
          >
            <Suspense fallback={<NoteTasksLoading readOnly={readOnly} />}>
              <NoteTasks
                store={store}
                workspaceId={workspaceId}
                fileId={fileId}
                onRead={showTasks}
              />
            </Suspense>
          </CollapsibleSection>
        </Inset>
        <Inset
          as="div"
          className={`max-h-1/3 shrink-0 overflow-y-auto ${tasksOpen && !tasksRead ? 'invisible' : ''}`}
        >
          <CollapsibleSection
            id="notes-backlinks"
            title="Links to this note"
            open={backlinksOpen}
            onToggle={setBacklinksOpen}
          >
            {/* The device can read every note for this, so a panel that
                nobody sees does not ask. */}
            {visible ? (
              <Backlinks
                store={store}
                accountId={accountId}
                workspaceId={workspaceId}
                fileId={fileId}
                restoring={restoring}
                onRead={showLinks}
              />
            ) : null}
          </CollapsibleSection>
          <div className={backlinksOpen && !linksRead ? 'invisible' : ''}>
            <RelatedPlace
              store={store}
              accountId={accountId}
              workspaceId={workspaceId}
              fileId={fileId}
            />
          </div>
        </Inset>
      </Panel>
    </FrameSide>
  );
}
