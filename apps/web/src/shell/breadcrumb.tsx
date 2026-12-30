import type { ReactNode } from 'react';
import { Link } from 'react-router';
import {
  Inline,
  focusOutline,
  noteNameReadOnlyClassName,
  phonePageNameClassName,
  transitionSurface,
} from '@tidynotebook/ui';
import { breadcrumbKey, type BreadcrumbPart } from '../lib/breadcrumb.ts';
import { HeaderLeafSlot } from './header-slot.tsx';
import { useHeaderSlot } from './header-slot-context.ts';

/**
 * Where the person is, as one line of the header.
 *
 * The workspace, then the folders of the open note, then the name of the note
 * or the page. Every part but the last one is a link, and the last one is the
 * name of the route, so it is the one part that never moves anywhere.
 * `lib/breadcrumb.ts` decides which parts a route yields.
 *
 * Below the medium width only the last part stays. A phone header holds the
 * drawer toggle, the actions of the route and the account, and the whole
 * path of a note does not fit beside them.
 *
 * The last part is a slot. A route that writes that part itself, such as the
 * note route with its name field, claims it through `HeaderLeafSlot` and the
 * word below is not drawn.
 */
export function Breadcrumb({
  parts,
  onSelectFolder,
}: {
  readonly parts: readonly BreadcrumbPart[];
  readonly onSelectFolder: (folder: string) => void;
}): ReactNode {
  const { leafFilled } = useHeaderSlot();
  return (
    <nav
      className="min-w-0 flex-1 max-md:min-w-touch-target"
      aria-label="Where you are"
    >
      <Inline
        gap={1}
        pad={0}
        align="center"
        as="ol"
        className="min-w-0 list-none text-body"
      >
        {parts.map((part, index) =>
          part.to === null ? (
            <Inline
              gap={1}
              align="center"
              as="li"
              className="min-w-0 flex-1"
              key={breadcrumbKey(part, index)}
            >
              {index === 0 ? null : (
                <span className="text-muted max-md:hidden" aria-hidden="true">
                  /
                </span>
              )}
              {leafFilled ? null : (
                <span className={`${noteNameReadOnlyClassName} text-strong`}>
                  {part.label}
                </span>
              )}
              <HeaderLeafSlot className="flex min-w-0 flex-1 items-center empty:hidden" />
            </Inline>
          ) : (
            // A separator stands between two parts and never after the
            // last one, which a page that is not the note ends on.
            <Inline
              gap={1}
              align="center"
              as="li"
              className={
                index === parts.length - 1
                  ? 'min-w-0 flex-1'
                  : 'shrink-0 max-md:hidden'
              }
              key={breadcrumbKey(part, index)}
            >
              {index === 0 ? null : (
                <span className="text-muted max-md:hidden" aria-hidden="true">
                  /
                </span>
              )}
              <Link
                className={`${index === parts.length - 1 ? `max-w-full ${phonePageNameClassName}` : 'max-w-32'} inline-flex items-center coarse:h-touch-target coarse:min-w-touch-target rounded-md text-muted no-underline hover:text-strong ${transitionSurface} ${focusOutline}`}
                to={part.to}
                onClick={() => {
                  if (part.folder !== null) onSelectFolder(part.folder);
                }}
              >
                <span className="truncate" data-tooltip={part.label}>
                  {part.label}
                </span>
              </Link>
            </Inline>
          ),
        )}
      </Inline>
    </nav>
  );
}
