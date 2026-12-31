import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { IconFrame } from './icons.tsx';
import {
  type MarkTone,
  markToneClassName,
  ownMarkClassName,
  presenceAvatarShape,
} from './identity-classes.ts';

const markSizeClassName = {
  workspace: 'size-5 rounded-sm text-avatar',
  large: 'size-8 rounded-md text-label',
  brand: 'size-7 rounded-md',
} as const;

function isOwnColour(tone: string): tone is `#${string}` {
  return tone.startsWith('#');
}

export function IdentityMark({
  children,
  size = 'workspace',
  tone = 'neutral',
}: {
  readonly children: ReactNode;
  readonly size?: keyof typeof markSizeClassName;
  /** A tone of the theme, or a free colour as `#rrggbb`. */
  readonly tone?: MarkTone | `#${string}`;
}): ReactNode {
  const mark = useRef<HTMLSpanElement>(null);
  const own = isOwnColour(tone) ? tone : '';
  useLayoutEffect(() => {
    mark.current?.style.setProperty('--mark-colour', own);
  }, [own]);
  return (
    <span
      ref={mark}
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden whitespace-nowrap ${isOwnColour(tone) ? ownMarkClassName(tone) : markToneClassName[tone]} ${markSizeClassName[size]}`}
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
  calm = false,
}: {
  readonly children: ReactNode;
  readonly slot?: number;
  readonly color?: string | undefined;
  readonly pending?: boolean;
  readonly idle?: boolean;
  readonly ring?: boolean;
  readonly compact?: boolean;
  /** A tint of the colour, for a person beside a text that matters more. */
  readonly calm?: boolean;
}): ReactNode {
  return (
    <span
      aria-hidden="true"
      data-presence-slot={pending ? undefined : slot}
      ref={pending ? undefined : paintPresence(color)}
      className={`${presenceAvatarShape} relative inline-flex ${ring ? 'size-6' : compact ? 'size-4' : 'size-5'} ${pending ? 'bg-surface text-muted' : calm ? 'bg-live-extra/30 text-live-tint-ink' : 'bg-live-extra text-live-ink'} ${ring ? `border border-overlay ring-1 ${idle ? 'ring-live-extra/60' : 'ring-live-extra'}` : ''}`}
    >
      {pending ? (
        <IconFrame className="absolute inset-0 size-full">
          <circle cx="12" cy="12" r="11" strokeDasharray="2 2" />
        </IconFrame>
      ) : null}
      {children}
    </span>
  );
}
