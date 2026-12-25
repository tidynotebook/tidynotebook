import type { ReactNode } from 'react';

/**
 * The name of a note in a list, with its folder after it. A long name gets
 * shorter and leaves room for the folder, which tells two such notes apart.
 */
export function NoteRowName({
  name,
  folder,
}: {
  readonly name: string;
  readonly folder: string | null;
}): ReactNode {
  if (folder === null)
    return (
      <span className="min-w-0 flex-1 truncate text-body text-strong">
        {name}
      </span>
    );
  return (
    <span className="flex min-w-0 flex-1 items-start text-body text-strong">
      <span className="min-w-0 truncate">{name}</span>
      <span className="min-w-24 flex-1 truncate whitespace-pre text-secondary text-muted">
        {` · ${folder}`}
      </span>
    </span>
  );
}
