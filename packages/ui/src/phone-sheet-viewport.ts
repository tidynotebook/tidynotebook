/** Keep phone sheets and their focused fields above the on-screen keyboard. */
import {
  coveredFoot,
  followVisibleArea,
  readVisibleArea,
} from './visible-area.ts';

/** Scrolls the field that has the focus inside `panel` into its view. */
export function revealFocusedField(panel: HTMLElement): void {
  const active = document.activeElement;
  if (
    !(active instanceof HTMLElement) ||
    !active.matches('input, textarea, select, [contenteditable="true"]') ||
    !panel.contains(active)
  )
    return;
  const edit = active.closest('[data-settings-inline-edit]');
  const scroller = edit?.closest('.ui-scroll-region');
  const target =
    edit &&
    scroller &&
    edit.getBoundingClientRect().height <= scroller.clientHeight
      ? edit
      : active;
  target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** Reveals the focused field of a panel in the next frame, and on each focus. */
function createReveal(panel: HTMLElement) {
  let frame = 0;
  const reveal = (): void => {
    window.cancelAnimationFrame(frame);
    frame = window.requestAnimationFrame(() => revealFocusedField(panel));
  };
  panel.addEventListener('focusin', reveal);
  return {
    reveal,
    stop: (): void => {
      window.cancelAnimationFrame(frame);
      panel.removeEventListener('focusin', reveal);
    },
  };
}

export function followPhoneSheetViewport(
  root: HTMLElement,
  panel: HTMLElement,
  fullHeight: boolean,
): () => void {
  const { reveal, stop: stopReveal } = createReveal(panel);
  const place = (): void => {
    const area = readVisibleArea();
    const height = area.bottom - area.top;
    root.style.top = `${String(area.top)}px`;
    root.style.bottom = 'auto';
    root.style.height = `${String(height)}px`;
    panel.style.maxHeight = fullHeight
      ? '100%'
      : `min(var(--spacing-sheet), ${String(height)}px)`;
    reveal();
  };
  place();
  const stop = followVisibleArea(place);
  return () => {
    stop();
    stopReveal();
    root.style.top = '';
    root.style.bottom = '';
    root.style.height = '';
    panel.style.maxHeight = '';
  };
}

/**
 * Keeps a sheet at the foot of the screen above the keyboard. The sheet keeps
 * its own place while nothing covers the foot of the page, which is also so
 * when the browser itself moved the page above the keyboard.
 */
export function followSideSheetViewport(sheet: HTMLElement): () => void {
  const { reveal, stop: stopReveal } = createReveal(sheet);
  const clear = (): void => {
    sheet.style.bottom = '';
    sheet.style.maxHeight = '';
  };
  const place = (): void => {
    const area = readVisibleArea();
    const covered = coveredFoot(area, document.documentElement.clientHeight);
    if (covered === 0) return clear();
    sheet.style.bottom = `${String(covered)}px`;
    sheet.style.maxHeight = `${String(area.bottom - area.top)}px`;
    reveal();
  };
  place();
  const stop = followVisibleArea(place);
  return () => {
    stop();
    stopReveal();
    clear();
  };
}
