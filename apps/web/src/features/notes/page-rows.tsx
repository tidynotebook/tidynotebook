import { useState, type ReactNode } from 'react';
import { pageListClassName } from '@tidynotebook/ui';
import { pinnedIndex } from '../../lib/row-window.ts';
import { useContentRowWindow } from '../../shell/content-row-window.ts';

/**
 * The rows of one list of a page, in a window around the view.
 *
 * The row with the focus stays in the document when a person scrolls it out
 * of the window, as the row of the tree does, so the focus never falls to the
 * page. The list keeps it by its key, because the list can sort again.
 */
export function PageRows({
  keys,
  row,
}: {
  readonly keys: readonly string[];
  readonly row: (index: number) => ReactNode;
}): ReactNode {
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const rows = useContentRowWindow(keys, pinnedIndex(keys, focusedKey));
  return (
    <ul className={pageListClassName()} ref={rows.listRef}>
      {rows.indexes.map((index) => {
        const key = keys[index];
        if (key === undefined) return null;
        return (
          <li
            className="flex"
            key={key}
            aria-posinset={index + 1}
            aria-setsize={keys.length}
            onFocus={() => setFocusedKey(key)}
            // A row gives up its place when the focus moves to another
            // element, and keeps it while the window of the browser is away.
            onBlur={(event) => {
              const next = event.relatedTarget;
              if (next instanceof Node && !event.currentTarget.contains(next))
                setFocusedKey((current) => (current === key ? null : current));
            }}
          >
            {row(index)}
          </li>
        );
      })}
    </ul>
  );
}
