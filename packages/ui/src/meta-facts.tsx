import type { ReactNode } from 'react';

/** Related facts wrap between complete facts and use one visible separator. */
export function MetaFacts({
  facts,
  className = '',
  as: Tag = 'p',
}: {
  readonly facts: readonly string[];
  readonly className?: string;
  readonly as?: 'p' | 'span';
}): ReactNode {
  return (
    <Tag
      className={`ui-meta-facts flex flex-wrap gap-x-1 gap-y-0 text-secondary text-muted ${className}`}
    >
      {facts.map((fact, index) => (
        <span key={`${index}:${fact}`} className="max-w-full wrap-anywhere">
          {fact}
          {index === facts.length - 1 ? '' : ' ·'}
        </span>
      ))}
    </Tag>
  );
}
