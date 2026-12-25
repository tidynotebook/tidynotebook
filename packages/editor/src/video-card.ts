/** The card that the note surface draws in place of a video. */
import { videoCard, type VideoCard } from '@tidynotebook/markdown';
import { focusOutline } from '@tidynotebook/ui';

export const videoOpenClassName = 'cm-np-video-open';

export function isVideo(destination: string): boolean {
  return videoCard(destination, '') !== null;
}

export function videoCardElement(card: VideoCard): HTMLElement {
  const box = document.createElement('span');
  box.className = 'cm-np-video';
  const title = document.createElement('span');
  title.className = 'cm-np-video-title';
  title.textContent = card.title;
  const open = document.createElement('a');
  open.className = `${videoOpenClassName} ${focusOutline}`;
  open.href = card.href;
  open.target = '_blank';
  open.rel = 'noopener noreferrer';
  open.setAttribute('aria-label', card.label);
  open.textContent = card.action;
  box.append(title, open);
  return box;
}

export const videoCardStyle = {
  '.cm-np-video': {
    display: 'inline-flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 'var(--spacing)',
    maxWidth: '100%',
    boxSizing: 'border-box',
    paddingInline: 'calc(var(--spacing) * 4)',
    paddingBlock: 'calc(var(--spacing) * 3)',
    border: '1px solid var(--notes-border-subtle)',
    borderRadius: 'var(--radius-lg)',
    backgroundColor: 'var(--notes-surface)',
    verticalAlign: 'middle',
    whiteSpace: 'normal',
    overflowWrap: 'anywhere',
  },
  // A title in another direction than the page keeps its own order.
  '.cm-np-video-title': {
    color: 'var(--notes-text-strong)',
    fontWeight: 'var(--font-weight-note-heading)',
    unicodeBidi: 'plaintext',
  },
  '.cm-np-video-open': {
    color: 'var(--notes-accent-text)',
    textDecorationLine: 'underline',
    textUnderlineOffset: '3px',
    borderRadius: 'var(--radius-sm)',
    cursor: 'pointer',
  },
};

/** A finger takes the full height of a control. */
export const videoCardTouchStyle = {
  '.cm-np-video-open': {
    display: 'inline-flex',
    alignItems: 'center',
    minHeight: 'var(--spacing-touch-target)',
  },
};
