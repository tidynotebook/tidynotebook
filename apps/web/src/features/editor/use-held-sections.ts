import { useCallback, useEffect, useState } from 'react';

/**
 * The longest time that a section of the side panel waits for the list above
 * it. A request can stay without an answer, and a section that moves late is
 * better than one that does not show.
 */
export const sectionWaitMs = 1500;

/** Whether a note of this session showed its links already. */
let linksReadBefore = false;

/**
 * Which sections of the side panel wait for the list above them.
 *
 * A list that arrives pushes what stands below it, so that shows with it. The
 * next note already knows the tasks, and its links mostly fit the place. One
 * limit counts from the opening of the note, so the waits do not add up.
 */
export function useHeldSections(): {
  readonly isLate: boolean;
  /** Whether "Links to this note" waits for the tasks. */
  readonly linksHeld: boolean;
  /** Whether "Related notes" waits for the links. */
  readonly relatedHeld: boolean;
  readonly showTasks: () => void;
  readonly showLinks: () => void;
} {
  const [isLate, setIsLate] = useState(false);
  const [tasksRead, setTasksRead] = useState(false);
  const [linksRead, setLinksRead] = useState(linksReadBefore);
  useEffect(() => {
    const timer = setTimeout(() => setIsLate(true), sectionWaitMs);
    return () => clearTimeout(timer);
  }, []);
  const showTasks = useCallback(() => setTasksRead(true), []);
  const showLinks = useCallback(() => {
    linksReadBefore = true;
    setLinksRead(true);
  }, []);
  return {
    isLate,
    linksHeld: !isLate && !tasksRead,
    relatedHeld: !isLate && !linksRead,
    showTasks,
    showLinks,
  };
}
