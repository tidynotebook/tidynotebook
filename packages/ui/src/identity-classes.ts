/** The colours of a mark. Each one is a `--color-mark-*` theme token. */
export type MarkTone =
  'neutral' | 'violet' | 'blue' | 'amber' | 'rose' | 'green' | 'indigo';

/** Full class names, so the Tailwind scan finds every one of them. */
export const markToneClassName: Readonly<Record<MarkTone, string>> = {
  neutral: 'bg-active text-strong',
  violet: 'bg-mark-violet text-mark-ink',
  blue: 'bg-mark-blue text-mark-ink',
  amber: 'bg-mark-amber text-mark-ink',
  rose: 'bg-mark-rose text-mark-ink',
  green: 'bg-mark-green text-mark-ink',
  indigo: 'bg-mark-indigo text-mark-ink',
};

export const presenceAvatarShape =
  'shrink-0 items-center justify-center rounded-full text-avatar';
