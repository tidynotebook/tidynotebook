import type { ReactNode } from 'react';
import { IconFrame } from './icons.tsx';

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

const markSizeClassName = {
  workspace: 'size-5 rounded-sm text-avatar',
  large: 'size-8 rounded-md text-label',
  brand: 'size-7 rounded-md',
} as const;

export function IdentityMark({
  children,
  size = 'workspace',
  tone = 'neutral',
}: {
  readonly children: ReactNode;
  readonly size?: keyof typeof markSizeClassName;
  readonly tone?: MarkTone;
}): ReactNode {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden whitespace-nowrap ${markToneClassName[tone]} ${markSizeClassName[size]}`}
    >
      {children}
    </span>
  );
}
export function TileSelectedBadge({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  return (
    <span
      data-mode-check=""
      aria-hidden="true"
      className="absolute right-2 top-2 inline-flex rounded-md bg-card text-strong"
    >
      {children}
    </span>
  );
}

function paintPresence(color?: string) {
  return (node: HTMLSpanElement | null): void => {
    node?.style.setProperty('--presence-color', color ?? '');
  };
}

export function PresenceDots({
  colors,
}: {
  readonly colors: readonly string[];
}): ReactNode {
  return (
    <span aria-hidden="true" className="inline-flex -space-x-0.5">
      {colors.map((color, index) => (
        <span
          key={index}
          ref={paintPresence(color)}
          className="size-2 rounded-full bg-live-extra ring-1 ring-surface"
        />
      ))}
    </span>
  );
}

export function PresenceAvatar({
  children,
  slot = 0,
  color,
  pending = false,
  idle = false,
  ring = false,
  compact = false,
}: {
  readonly children: ReactNode;
  readonly slot?: number;
  readonly color?: string | undefined;
  readonly pending?: boolean;
  readonly idle?: boolean;
  readonly ring?: boolean;
  readonly compact?: boolean;
}): ReactNode {
  return (
    <span
      aria-hidden="true"
      data-presence-slot={pending ? undefined : slot}
      ref={pending ? undefined : paintPresence(color)}
      className={`${presenceAvatarShape} relative inline-flex ${ring ? 'size-6' : compact ? 'size-4' : 'size-5'} ${pending ? 'bg-surface text-muted' : 'bg-live-extra text-live-ink'} ${ring ? `border border-overlay ring-1 ${idle ? 'ring-live-extra/60' : 'ring-live-extra'}` : ''}`}
    >
      {pending ? (
        <IconFrame size={20} className="absolute inset-0">
          <circle cx="12" cy="12" r="11" strokeDasharray="2 2" />
        </IconFrame>
      ) : null}
      {children}
    </span>
  );
}

export const presenceAvatarShape =
  'shrink-0 items-center justify-center rounded-full text-avatar';
