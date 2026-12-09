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

/**
 * How the side panel shows at the width of the frame. `wide` docks it beside
 * the page and the left sidebar as they are. `medium` docks it only when a
 * person opens it, and the left sidebar steps aside while it is open. `sheet`
 * opens it as a sheet over the lower part of the page.
 */
export type SideBand = 'wide' | 'medium' | 'sheet';

/** The narrowest column that a task list keeps, with its gutters. */
export const taskListMinimum = 520;

/**
 * The band of the side panel. The free main width counts the left sidebar as
 * it is, open or hidden. A frame whose left sidebar is a drawer is short, so
 * it is never wide.
 */
export function sideBand(
  frame: number,
  minimum: number,
  left: number,
  right: number,
  leftHidden: boolean,
  drawer: boolean,
): SideBand {
  if (!drawer && frame - (leftHidden ? 0 : left) - right >= minimum)
    return 'wide';
  if (frame - right >= minimum) return 'medium';
  return 'sheet';
}

/**
 * Whether the side panel shows. Only the wide band reads the device
 * preference. A shorter band starts collapsed and shows the panel only while
 * a person has opened it on this screen.
 */
export function sidePanelShown(
  band: SideBand,
  saved: PanelSize,
  openedHere: boolean,
): boolean {
  return band === 'wide' ? !saved.collapsed : openedHere;
}

/**
 * The result of the show or hide control. The wide band stores the choice on
 * the device. A shorter band changes the open state of this screen only, so a
 * short window never opens the panel by surprise later.
 */
export function toggleSidePanel(
  band: SideBand,
  saved: PanelSize,
  openedHere: boolean,
): { readonly store: PanelSize | null; readonly openedHere: boolean } {
  if (band === 'wide')
    return {
      store: { ...saved, collapsed: !saved.collapsed },
      openedHere: false,
    };
  return { store: null, openedHere: !openedHere };
}
