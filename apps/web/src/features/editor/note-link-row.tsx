import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { rowClassName } from '@tidynotebook/ui';
import { baseNameOf, displayNoteName, folderOf } from '../../lib/note-name.ts';

/**
 * One link to a note in the side region.
 *
 * It is the one clickable row of the product, from `rowClassName`, so a link
 * to a note here hovers, marks and focuses like a row of the folder tree.
 */
export function NoteLinkRow({
  workspaceId,
  fileId,
  path,
  detail,
  twin = false,
}: {
  readonly workspaceId: string;
  readonly fileId: string;
  readonly path: string;
  /** What a person reads under the name, in place of the folder. */
  readonly detail?: string;
  /** True when a row of the same name is near, so the folder shows too. */
  readonly twin?: boolean;
}): ReactNode {
  const name = displayNoteName(baseNameOf(path));
  const folder = folderOf(path);
  const below =
    detail === undefined
      ? folder
      : twin && folder !== ''
        ? `${folder} · ${detail}`
        : detail;
  const place = folder === '' ? name : `${name}, in ${folder}`;
  return (
    <li>
      <Link
        className={rowClassName({ contentEdge: true })}
        to={`/w/${workspaceId}/notes/${fileId}`}
        aria-label={detail === undefined ? place : `${place}. ${detail}`}
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="wrap-anywhere">{name}</span>
          {below === '' ? null : (
            <span className="wrap-anywhere text-secondary text-muted">
              {below}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}
