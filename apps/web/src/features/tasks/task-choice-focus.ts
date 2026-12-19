import type { KeyboardEvent } from 'react';

export function moveTaskChoiceFocus(event: KeyboardEvent, list: HTMLElement) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const rows = [...list.querySelectorAll<HTMLButtonElement>('[data-menu-row]')];
  if (!rows.length) return;
  event.preventDefault();
  const index = rows.findIndex((item) => item === event.target);
  const next = event.key === 'ArrowDown' ? index + 1 : Math.max(0, index) - 1;
  rows[(next + rows.length) % rows.length]?.focus();
}
