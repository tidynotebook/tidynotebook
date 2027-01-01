import { buttonClassName } from './control-classes.ts';
import { transitionSurface } from './motion.ts';

/**
 * The approved history controls are tools of the format row.
 *
 * The button uses the compact target. Undo and Redo show the same 16 px
 * glyph size, fill and colours as the other tools. A history
 * control is unavailable through `aria-disabled` and not `disabled`, so it
 * keeps the focus, and its muted colour is written here and not read from a
 * `group-disabled` state that never applies to it.
 */
export function historyButtonClassName(): string {
  return buttonClassName({
    variant: 'ghost',
    size: 'compact',
    iconOnly: true,
    compact: true,
    className: 'shrink-0 aria-disabled:cursor-not-allowed',
  });
}

/** The visible surface of a history control, as a small compact tool. */
export function historyButtonVisualClassName(disabled: boolean): string {
  return [
    `inline-flex items-center justify-center rounded-md ${transitionSurface}`,
    'group-focus-visible:focus-outline',
    disabled
      ? 'bg-transparent text-muted'
      : 'bg-transparent text-strong group-hover:bg-hover',
    'h-7 w-7',
  ].join(' ');
}

/** A history shortcut uses words that also work in a screen reader. */
export function historyButtonName(
  action: 'undo' | 'redo',
  apple: boolean,
): {
  readonly label: string;
  readonly tooltip: string;
} {
  const label = action === 'undo' ? 'Undo' : 'Redo';
  return {
    label,
    tooltip: `${label} (${apple ? 'Cmd' : 'Ctrl'}+${action === 'redo' ? 'Shift+' : ''}Z)`,
  };
}
