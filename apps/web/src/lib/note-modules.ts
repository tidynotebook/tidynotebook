export const loadNoteView = () => import('../features/notes/note-view.tsx');
export const loadNoteEditor = () =>
  import('../features/editor/note-loader.tsx');

let preloading: Promise<unknown> | undefined;

function preloadNoteModules(): void {
  if (preloading !== undefined) return;
  const connection = 'connection' in navigator ? navigator.connection : null;
  if (
    typeof connection === 'object' &&
    connection !== null &&
    'saveData' in connection &&
    connection.saveData === true
  )
    return;

  preloading = Promise.all([loadNoteView(), loadNoteEditor()]).catch(() => {
    preloading = undefined;
  });
}

export function preloadNoteOnPointer(
  event: Pick<PointerEvent, 'pointerType' | 'buttons'>,
): void {
  if (
    event.buttons === 0 &&
    (event.pointerType === 'mouse' || event.pointerType === 'pen')
  )
    preloadNoteModules();
}

export function preloadNoteOnFocus(event: {
  readonly currentTarget: HTMLElement;
}): void {
  if (event.currentTarget.matches(':focus-visible')) preloadNoteModules();
}
