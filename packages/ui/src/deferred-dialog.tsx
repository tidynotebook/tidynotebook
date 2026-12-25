/** Load an action on demand while its modal frame and focus remain available. */
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { type DialogWidth } from './dialog.tsx';
import { DeferredDialogOpener } from './dialog-layout-context.ts';
import { DialogLoading, TypedText } from './dialog-loading.tsx';

export function deferredDialog<
  Props extends { readonly open: boolean; readonly onClose: () => void },
>(
  load: () => Promise<{ default: ComponentType<Props> }>,
  title: string,
  width: DialogWidth = 'small',
): ComponentType<Props> & {
  readonly preload: () => Promise<{ default: ComponentType<Props> }>;
} {
  let pending: Promise<{ default: ComponentType<Props> }> | undefined;
  const preload = () => {
    if (pending) return pending;
    const request = load();
    pending = request;
    // An intent is not an action. A failed preload can retry when selected.
    void request.catch(() => {
      if (pending === request) pending = undefined;
    });
    return request;
  };
  const Content = lazy(preload);
  function DeferredDialog(props: Props): ReactNode {
    // Some actions finish their work after the frame closes, such as creating
    // a note from a chosen template. Keep that loaded action mounted.
    const [used, setUsed] = useState(props.open);
    useEffect(() => {
      if (props.open) setUsed(true);
    }, [props.open]);
    const opener = useMemo(
      () =>
        props.open &&
        typeof document !== 'undefined' &&
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null,
      [props.open],
    );
    const typed = useRef('');
    if (!props.open && !used) return null;
    return (
      <DeferredDialogOpener.Provider value={opener}>
        <Suspense
          fallback={
            props.open ? (
              <DialogLoading
                title={title}
                width={width}
                onClose={() => {
                  typed.current = '';
                  props.onClose();
                }}
                onTyped={(text) => {
                  typed.current = text;
                }}
              />
            ) : null
          }
        >
          <Content {...props} />
          <TypedText text={typed} />
        </Suspense>
      </DeferredDialogOpener.Provider>
    );
  }
  return Object.assign(DeferredDialog, { preload });
}
