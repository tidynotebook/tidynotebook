import type { MarkTone } from './identity-classes.ts';

/** The theme variable behind the fill of each tone. */
export const markToneVariable: Readonly<Record<MarkTone, string>> = {
  neutral: '--notes-surface-active',
  violet: '--color-live-0',
  blue: '--color-live-1',
  amber: '--color-live-2',
  rose: '--color-live-3',
  green: '--color-live-4',
  indigo: '--color-live-5',
};
