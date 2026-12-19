/** The expanded drawing reuses the image viewer, with a second sandboxed frame. */
import { createRoot } from 'react-dom/client';
import { VectorViewer } from '../features/editor/image-viewer.tsx';
import { type Options, Drawing } from './drawing.tsx';

export function openDiagramViewer(
  options: Options & {
    readonly returnFocus: () => void;
    readonly onClosed: () => void;
  },
): () => void {
  const mount = document.createElement('div');
  document.body.append(mount);
  const root = createRoot(mount);
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    root.unmount();
    mount.remove();
    options.onClosed();
  };
  root.render(
    <VectorViewer
      onClose={close}
      returnFocus={options.returnFocus}
      content={{
        title: 'Diagram',
        render: ({ scale, onSize, onError }) => (
          <Drawing
            options={options}
            scale={scale}
            onSize={onSize}
            onError={onError}
          />
        ),
      }}
    />,
  );
  return close;
}
