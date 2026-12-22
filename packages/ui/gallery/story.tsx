import { useRef, useState, type ReactNode, type RefObject } from 'react';
import * as ui from '../src/index.ts';

const { Button } = ui;

/** One entry of the gallery: some components in their states. */
export type Story = {
  readonly name: string;
  /** The exports of the package that this entry shows. */
  readonly shows: readonly (keyof typeof ui)[];
  readonly states: Readonly<Record<string, () => ReactNode>>;
};

export const nothing = (): void => {};

/** Holds the value of a control, so a person can use it. */
export function Held<Value>({
  initial,
  children,
}: {
  readonly initial: Value;
  readonly children: (value: Value, set: (next: Value) => void) => ReactNode;
}): ReactNode {
  const [value, setValue] = useState(initial);
  return children(value, setValue);
}

/** Opens an overlay from its own button. */
export function Opened({
  children,
}: {
  readonly children: (
    close: () => void,
    anchor: RefObject<HTMLButtonElement | null>,
  ) => ReactNode;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        variant="secondary"
        buttonRef={anchor}
        onClick={() => setOpen(true)}
      >
        Open
      </Button>
      {open ? children(() => setOpen(false), anchor) : null}
    </>
  );
}
