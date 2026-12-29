import type { ReactNode } from 'react';
import { noteNoticeColumn } from './frame-classes.ts';

/**
 * A message in the place of the format toolbar. The row always has the height
 * of the toolbar, so the text below stays when one takes the place of the
 * other, or when the message comes late.
 */
export function NoteToolRow({
  children,
}: {
  readonly children?: ReactNode;
}): ReactNode {
  return (
    <div className={`shrink-0 ${noteNoticeColumn}`} data-note-tool-row="">
      <div className="col-start-2 grid items-center *:col-start-1 *:row-start-1">
        <div className="invisible py-2" aria-hidden="true">
          <div className="h-compact-control coarse:h-touch-target" />
        </div>
        {children}
      </div>
    </div>
  );
}

/** The text of a note at the place where the editor will show it. */
export function NoteSourceText({
  children,
}: {
  readonly children: string;
}): ReactNode {
  return (
    <div className={`min-h-0 flex-1 overflow-y-auto py-6 ${noteNoticeColumn}`}>
      <pre className="col-start-2 m-0 min-w-0 whitespace-pre-wrap break-words font-note text-note text-strong">
        {children}
      </pre>
    </div>
  );
}
