export type Space = 0 | 0.5 | 1 | 2 | 3 | 4 | 6 | 8 | 12;

export type DensityValue<T> = T | { readonly fine: T; readonly coarse: T };

export type SpaceValue = DensityValue<Space>;

/** `edge` is the inset of a dialog. It is smaller in a low window. */
export type EdgeValue = DensityValue<Space | 'edge'>;

export type InsetProps = {
  readonly pad?: SpaceValue | undefined;
  readonly padX?: SpaceValue | undefined;
  readonly padY?: EdgeValue | undefined;
};

const spaces = {
  gx: {
    0: 'gap-x-0',
    0.5: 'gap-x-0.5',
    1: 'gap-x-1',
    2: 'gap-x-2',
    3: 'gap-x-3',
    4: 'gap-x-4',
    6: 'gap-x-6',
    8: 'gap-x-8',
    12: 'gap-x-12',
  },
  gy: {
    0: 'gap-y-0',
    0.5: 'gap-y-0.5',
    1: 'gap-y-1',
    2: 'gap-y-2',
    3: 'gap-y-3',
    4: 'gap-y-4',
    6: 'gap-y-6',
    8: 'gap-y-8',
    12: 'gap-y-12',
  },
  p: {
    0: 'p-0',
    0.5: 'p-0.5',
    1: 'p-1',
    2: 'p-2',
    3: 'p-3',
    4: 'p-4',
    6: 'p-6',
    8: 'p-8',
    12: 'p-12',
  },
  px: {
    0: 'px-0',
    0.5: 'px-0.5',
    1: 'px-1',
    2: 'px-2',
    3: 'px-3',
    4: 'px-4',
    6: 'px-6',
    8: 'px-8',
    12: 'px-12',
  },
  py: {
    0: 'py-0',
    0.5: 'py-0.5',
    1: 'py-1',
    2: 'py-2',
    3: 'py-3',
    4: 'py-4',
    6: 'py-6',
    8: 'py-8',
    12: 'py-12',
    edge: 'py-dialog-edge',
  },
  gap: {
    0: 'gap-0',
    0.5: 'gap-0.5',
    1: 'gap-1',
    2: 'gap-2',
    3: 'gap-3',
    4: 'gap-4',
    6: 'gap-6',
    8: 'gap-8',
    12: 'gap-12',
    edge: 'gap-dialog-edge',
  },
} as const;

export function spaceClasses<K extends keyof typeof spaces>(
  kind: K,
  value: DensityValue<keyof (typeof spaces)[K]> | undefined,
): string {
  if (value === undefined) return '';
  const steps = spaces[kind];
  return typeof value === 'object'
    ? `${String(steps[value.fine])} narrow-coarse:${String(steps[value.coarse])}`
    : String(steps[value]);
}

export function insetClasses({ pad, padX, padY }: InsetProps): string {
  return [
    spaceClasses('p', pad),
    spaceClasses('px', padX),
    spaceClasses('py', padY),
  ].join(' ');
}

export function compositionData(
  kind: string,
  props: InsetProps & {
    readonly gap?: EdgeValue | undefined;
    readonly gapX?: SpaceValue | undefined;
    readonly gapY?: SpaceValue | undefined;
  },
): Record<string, string> {
  const result: Record<string, string> = { 'data-ui-layout': kind };
  for (const [key, value] of Object.entries(props))
    if (value !== undefined)
      result[`data-ui-${key.toLowerCase()}`] = JSON.stringify(value);
  return result;
}
