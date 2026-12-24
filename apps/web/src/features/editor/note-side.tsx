/**
 * The note outline and inbound links share one side region.
 *
 * The region takes no width from the note text. It appears only from the extra
 * large width up, where the measure and the region both fit, so a note on a
 * laptop keeps its full measure.
 */
import { lazy, Suspense, useState, type ReactNode } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { FrameSide, Inset, Panel, CollapsibleSection } from '@tidynotebook/ui';
import { OutlinePanel } from './outline.tsx';
import { Backlinks } from './backlinks.tsx';
import { NoteWordCount } from './note-word-count.tsx';
import {
  noteOutlineScrollClassName,
  noteSideRegionClassName,
} from '../../lib/note-column.ts';

const NoteTasks = lazy(async () => ({
  default: (await import('../tasks/note-tasks.tsx')).NoteTasks,
}));

export function NoteSide({
  store,
  accountId,
  workspaceId,
  fileId,
  text,
}: {
  readonly store: LocalStore;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
  readonly text: string;
}): ReactNode {
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [tasksOpen, setTasksOpen] = useState(true);
  const [backlinksOpen, setBacklinksOpen] = useState(true);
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
        <Inset
          as="div"
          className="max-h-1/2 shrink-0 overflow-y-auto overscroll-contain"
        >
          <CollapsibleSection
            id="notes-tasks"
            title="Tasks"
            open={tasksOpen}
            onToggle={setTasksOpen}
          >
            <Suspense fallback={null}>
              <NoteTasks
                store={store}
                workspaceId={workspaceId}
                fileId={fileId}
              />
            </Suspense>
          </CollapsibleSection>
        </Inset>
        <Inset
          as="div"
          className="max-h-1/2 shrink-0 overflow-y-auto overscroll-contain"
        >
          <CollapsibleSection
            id="notes-backlinks"
            title="Links to this note"
            open={backlinksOpen}
            onToggle={setBacklinksOpen}
          >
            <Backlinks
              store={store}
              accountId={accountId}
              workspaceId={workspaceId}
              fileId={fileId}
            />
          </CollapsibleSection>
        </Inset>
      </Panel>
    </FrameSide>
  );
}
