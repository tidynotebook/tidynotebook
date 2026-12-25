/** Load an action on demand while its modal frame and focus remain available. */
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { type DialogWidth } from './dialog.tsx';
import { DeferredDialogOpener } from './dialog-layout-context.ts';
import { DialogLoading, HeldText } from './dialog-loading.tsx';
import type { HeldTyping } from './held-typing.ts';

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
  let held: HeldTyping | null = null;
  const Content = lazy(async () => {
    const module = await preload();
    await held?.settled();
    return module;
  });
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
    const hold = useCallback((typing: HeldTyping) => {
      held = typing;
      return () => {
        held = null;
        typed.current = typing.end();
      };
    }, []);
    if (!props.open && !used) return null;
    return (
      <DeferredDialogOpener.Provider value={opener}>
        <Suspense
          fallback={
            props.open ? (
              <DialogLoading
                title={title}
                width={width}
                onClose={props.onClose}
                onHold={hold}
              />
            ) : null
          }
        >
          <Content {...props} />
          <HeldText text={typed} open={props.open} />
        </Suspense>
      </DeferredDialogOpener.Provider>
    );
  }
  return Object.assign(DeferredDialog, { preload });
}
