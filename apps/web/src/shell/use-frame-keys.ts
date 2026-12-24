import { useEffect, useEffectEvent } from 'react';
import {
  frameKeyCommand,
  isShortcutsKey,
  type FrameKeyCommand,
} from './frame-keys.ts';

const dialogIsOpen = (): boolean =>
  document.querySelector('[role="dialog"], dialog[open]') !== null;

/** Runs the keys of the frame while it is on the screen. */
export function useFrameKeys(
  commands: Readonly<Record<FrameKeyCommand | 'openShortcuts', () => void>>,
) {
  const run = useEffectEvent((command: keyof typeof commands) =>
    commands[command](),
  );
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const command = frameKeyCommand(event);
      if (command === null) return;
      if (command !== 'loadPalette') event.preventDefault();
      // Settings renders inside the app, which a portalled dialog makes inert.
      if (
        command === 'openSettings' &&
        document.querySelector('body > [data-notes-dialog-root]:not([inert])')
      )
        return;
      if (command === 'newNote' && (event.repeat || dialogIsOpen())) return;
      run(command);
    };
    const onShortcutsKeyDown = (event: KeyboardEvent): void => {
      if (!isShortcutsKey(event) || dialogIsOpen()) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) run('openShortcuts');
    };
    window.addEventListener('keydown', onKeyDown);
    // Capture this key before the editor can use it to change a code block.
    window.addEventListener('keydown', onShortcutsKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keydown', onShortcutsKeyDown, true);
    };
  }, []);
}
