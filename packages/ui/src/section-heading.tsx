import type { ReactNode } from 'react';
import { Stack, Inline, Divider } from './primitives.tsx';
/** A group label and its optional count share one line. The parent owns the next gap. */
export function SectionHeading({
  label,
  count,
  action,
  divider = false,
  danger = false,
  id,
  level = 3,
}: {
  readonly label: ReactNode;
  readonly count?: ReactNode;
  readonly action?: ReactNode;
  /** `space` keeps the place of the line, for a card that starts on it. */
  readonly divider?: boolean | 'space';
  readonly danger?: boolean;
  readonly id?: string;
  /** `2` when the group stands directly under the title of the page. */
  readonly level?: 2 | 3;
}): ReactNode {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <Stack gap={2}>
      <Inline gap={2} wrap>
        <Heading
          id={id}
          className={`min-w-0 flex-1 text-group ${danger ? 'text-danger' : 'text-muted'}`}
        >
          {label}
        </Heading>
        {count === undefined ? null : (
          <span className="shrink-0 text-secondary text-muted">{count}</span>
        )}
        {action}
      </Inline>
      {divider ? (
        <div className={divider === 'space' ? 'invisible' : undefined}>
          <Divider />
        </div>
      ) : null}
    </Stack>
  );
}
const pillTones = {
  neutral: 'bg-hover text-muted row-hover-text',
  accent: 'bg-accent-surface text-strong',
  success: 'bg-success-surface text-strong',
  danger: 'bg-danger-surface text-strong',
};
const pillDots = {
  neutral: '',
  accent: 'bg-accent',
  success: 'bg-success',
  danger: 'bg-danger',
};

export function Pill({
  children,
  tone = 'neutral',
  shrink = false,
  className = '',
}: {
  readonly children: ReactNode;
  readonly tone?: 'neutral' | 'accent' | 'success' | 'danger';
  readonly shrink?: boolean;
  readonly className?: string;
}): ReactNode {
  return (
    <span
      className={`inline-flex ${shrink ? 'min-w-0' : 'shrink-0'} items-center gap-1 rounded-sm px-2 py-0.5 text-secondary ${pillTones[tone]} ${className}`}
    >
      {tone === 'neutral' ? null : (
        <span
          aria-hidden="true"
          className={`size-1.5 shrink-0 rounded-full ${pillDots[tone]}`}
        />
      )}
      {children}
    </span>
  );
}
