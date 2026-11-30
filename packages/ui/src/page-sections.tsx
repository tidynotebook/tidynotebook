import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Inset } from './primitives.tsx';
import { CollapsibleSection } from './controls.tsx';
import { rowClassName } from './control-classes.ts';
import {
  currentPageSection,
  sectionScrollTop,
  type ChosenPageSection,
  type PageSection,
} from './layout-classes.ts';

/** The element that a row of the list brings into view. */
function sectionTarget(id: string): HTMLElement | null {
  const heading = document.getElementById(id);
  if (heading === null) return null;
  return heading.closest('section') ?? heading;
}

/** The nearest ancestor that scrolls, where the page sits. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (
    let parent = element.parentElement;
    parent !== null;
    parent = parent.parentElement
  ) {
    const overflow = getComputedStyle(parent).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return parent;
  }
  return null;
}

/**
 * The list of the sections of a page, with the section in view marked.
 *
 * It is the outline of a page, so it takes the section and the rows of the
 * note outline. A row brings its section to the top of the scroller of the
 * page and marks it, and the next scroll of the person moves the mark again,
 * from the rule of `currentPageSection`.
 */
export function PageSections({
  sections,
  overlay,
}: {
  readonly overlay: boolean;
  readonly sections: readonly PageSection[];
}): ReactNode {
  const [open, setOpen] = useState(true);
  const [current, setCurrent] = useState<string | null>(null);
  const chosen = useRef<ChosenPageSection | null>(null);
  // The effect reads the sections again only when the list itself changes,
  // and not for each new array with the same rows.
  const ids = sections.map((section) => section.id).join('\n');
  useEffect(() => {
    const order = ids.split('\n');
    const first = sectionTarget(order[0] ?? '');
    const scroller = first === null ? null : scrollerOf(first);
    if (scroller === null) return;
    const read = (): void => {
      const origin = scroller.getBoundingClientRect().top;
      const tops = order.flatMap((id) => {
        const target = sectionTarget(id);
        return target === null
          ? []
          : [{ id, top: target.getBoundingClientRect().top - origin }];
      });
      const atEnd =
        scroller.scrollTop > 0 &&
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
      const next = currentPageSection(
        tops,
        atEnd,
        chosen.current,
        scroller.scrollTop,
      );
      if (next !== chosen.current?.id) chosen.current = null;
      setCurrent(next);
    };
    read();
    scroller.addEventListener('scroll', read, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', read);
    };
  }, [ids]);
  const list = (
    <ol className="m-0 list-none p-0">
      {sections.map((section) => {
        const marked = section.id === current;
        return (
          <li key={section.id}>
            <button
              type="button"
              className={rowClassName({
                current: marked,
                className: 'w-full text-left',
              })}
              aria-current={marked ? 'location' : undefined}
              onClick={(): void => {
                const target = sectionTarget(section.id);
                const scroller = target === null ? null : scrollerOf(target);
                if (target === null || scroller === null) return;
                scroller.scrollTo({
                  top: sectionScrollTop(
                    scroller.scrollTop,
                    target.getBoundingClientRect().top,
                    scroller.getBoundingClientRect().top,
                  ),
                });
                // The scroller clamps the offset at its end, so the mark
                // holds at the offset it reached and not the one it asked.
                chosen.current = {
                  id: section.id,
                  scrollTop: scroller.scrollTop,
                };
                setCurrent(section.id);
              }}
            >
              <span className="min-w-0 flex-1 truncate">{section.title}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
  if (overlay)
    return (
      <Inset padX={4} padY={2}>
        {list}
      </Inset>
    );
  return (
    <CollapsibleSection
      id="page-sections"
      title="On this page"
      open={open}
      onToggle={setOpen}
    >
      {list}
    </CollapsibleSection>
  );
}
