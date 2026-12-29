/**
 * Keeps each scroll position around a field through a change of the field.
 *
 * Chromium scrolls a focused input into view when its type changes. Returns
 * the function that puts every position back after the change.
 */
export function holdScroll(field: HTMLElement): () => void {
  const held: [Element, number][] = [];
  for (let box = field.parentElement; box; box = box.parentElement)
    held.push([box, box.scrollTop]);
  return () => {
    for (const [box, top] of held)
      if (box.scrollTop !== top) box.scrollTop = top;
  };
}
