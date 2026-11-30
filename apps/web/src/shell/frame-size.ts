export type FrameEdge = 'left' | 'right';

export interface PanelSize {
  readonly width: number;
  readonly collapsed: boolean;
}

export const panelLimits = {
  left: { min: 272, initial: 304, max: 480 },
  right: { min: 256, initial: 288, max: 480 },
} as const;

const oldWidths = { narrow: 272, medium: 304, wide: 336, widest: 368 };

export function panelWidth(edge: FrameEdge, width: number): number {
  const { min, max } = panelLimits[edge];
  return Math.min(max, Math.max(min, Math.round(width)));
}

export function readPanelSize(
  edge: FrameEdge,
  stored: string | null,
): PanelSize {
  const initial = { width: panelLimits[edge].initial, collapsed: false };
  if (!stored) return initial;
  try {
    const value: unknown = JSON.parse(stored);
    if (value === null || typeof value !== 'object') return initial;
    const legacy =
      edge === 'left' && 'step' in value
        ? Object.entries(oldWidths).find(([step]) => value.step === step)?.[1]
        : undefined;
    const width =
      'width' in value &&
      typeof value.width === 'number' &&
      Number.isFinite(value.width)
        ? panelWidth(edge, value.width)
        : (legacy ?? initial.width);
    return {
      width,
      collapsed: 'collapsed' in value && value.collapsed === true,
    };
  } catch {
    return initial;
  }
}

export function framePlacement(
  frame: number,
  measureWithGutters: number,
  left: number,
  right: number,
  leftHidden = false,
) {
  const drawer = frame - left < measureWithGutters;
  const overlay =
    frame - (drawer || leftHidden ? 0 : left) - right < measureWithGutters;
  return { drawer, overlay };
}
