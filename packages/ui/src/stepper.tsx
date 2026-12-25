/** A number that a person changes one step at a time. */
import type { ReactNode } from 'react';
import { Button } from './controls.tsx';
import { PlusIcon } from './icons.tsx';
import { MinusIcon } from './page-icons.tsx';

/**
 * Two buttons around the value.
 *
 * A button at its limit stays in the tab order, so a person who steps to the
 * end with the keyboard keeps the focus.
 */
export function Stepper({
  label,
  value,
  unit,
  minimum,
  maximum,
  lessLabel,
  moreLabel,
  onChange,
}: {
  readonly label: string;
  readonly value: number;
  readonly unit: string;
  readonly minimum: number;
  readonly maximum: number;
  readonly lessLabel: string;
  readonly moreLabel: string;
  readonly onChange: (value: number) => void;
}): ReactNode {
  const step = (name: string, icon: ReactNode, next: number): ReactNode => {
    const available = next >= minimum && next <= maximum;
    return (
      <Button
        variant="ghost"
        label={name}
        icon={icon}
        aria-disabled={!available}
        className="aria-disabled:cursor-not-allowed aria-disabled:text-muted"
        onClick={() => {
          if (available) onChange(next);
        }}
      />
    );
  };
  return (
    <div role="group" aria-label={label} className="flex items-center gap-1">
      {step(lessLabel, <MinusIcon />, value - 1)}
      <output className="min-w-12 text-center text-body text-strong tabular-nums">
        {value} {unit}
      </output>
      {step(moreLabel, <PlusIcon />, value + 1)}
    </div>
  );
}
