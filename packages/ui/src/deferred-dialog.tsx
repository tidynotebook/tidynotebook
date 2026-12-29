/** Load an action on demand while its modal frame and focus remain available. */
import {
  lazy,
  Suspense,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { type DialogWidth } from './dialog.tsx';
import { DialogFrameContext, newDialogPlace } from './dialog-layout-context.ts';
import { DialogLoading, HeldText } from './dialog-loading.tsx';
import type { HeldTyping } from './held-typing.ts';
import { loadDialogHelpers } from './use-dialog-place.ts';

export function deferredDialog<
  Props extends { readonly open: boolean; readonly onClose: () => void },
>(
  load: () => Promise<{ default: ComponentType<Props> }>,
  title: string | ((props: Props) => string),
  width: DialogWidth = 'small',
): ComponentType<Props> & {
  readonly preload: () => Promise<{ default: ComponentType<Props> }>;
} {
  let pending: Promise<{ default: ComponentType<Props> }> | undefined;
  let loaded: ComponentType<Props> | undefined;
  const preload = () => {
    if (pending) return pending;
    const request = Promise.all([load(), loadDialogHelpers()]).then(
      ([module]) => module,
    );
    pending = request;
    // An intent is not an action. A failed preload can retry when selected.
    void request.then(
      (module) => {
        loaded = module.default;
      },
      () => {
        if (pending === request) pending = undefined;
      },
    );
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
    // Code that is there already opens with no loading state.
    const [View, setView] = useState<ComponentType<Props> | typeof Content>();
    if (props.open && View === undefined) setView(() => loaded ?? Content);
    const [place] = useState(newDialogPlace);
    const frame = useMemo(
      () => ({
        opener:
          props.open &&
          typeof document !== 'undefined' &&
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null,
        place,
      }),
      [props.open, place],
    );
    const isOpen = useRef(false);
    useLayoutEffect(() => {
      isOpen.current = props.open;
      return () => {
        isOpen.current = false;
      };
    }, [props.open]);
    const typed = useRef('');
    const hold = useCallback((typing: HeldTyping) => {
      held = typing;
      return () => {
        held = null;
        typed.current = typing.end();
      };
    }, []);
    if (View === undefined) return null;
    return (
      <DialogFrameContext value={frame}>
        <Suspense
          fallback={
            props.open ? (
              <DialogLoading
                title={typeof title === 'string' ? title : title(props)}
                width={width}
                onClose={props.onClose}
                onHold={hold}
                returnFocus={() => {
                  // The content of an open dialog takes the focus itself.
                  if (!isOpen.current) frame.opener?.focus();
                }}
              />
            ) : null
          }
        >
          <View {...props} />
          <HeldText text={typed} open={props.open} />
        </Suspense>
      </DialogFrameContext>
    );
  }
  return Object.assign(DeferredDialog, { preload });
}
