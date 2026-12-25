import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { typeInFocusedField } from '@tidynotebook/ui';
import type { ModuleLoad } from '../lib/module-load.ts';
import { holdTyping, type HeldTyping } from './held-typing.ts';

/**
 * A dialog whose code loads when a person opens it. A load that ends after
 * `owner` changed or the frame left opens nothing.
 *
 * The text that the person types during the load goes to the field of the
 * dialog that has the focus at its first render.
 */
export function useOnDemandView<T>(
  load: () => Promise<ModuleLoad<T>>,
  owner: string,
  label: string,
  onOpen?: () => void,
) {
  // The view is a component, and a state setter calls a bare function.
  const [loaded, setLoaded] = useState<{ readonly view: T } | null>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const held = useRef<HeldTyping | null>(null);
  const release = (): string => {
    const text = held.current?.end() ?? '';
    held.current = null;
    return text;
  };
  useEffect(
    () => () => {
      held.current?.end();
      held.current = null;
    },
    [owner],
  );
  const request = (): void => {
    if (held.current !== null) return;
    setFailed(false);
    if (loaded !== null) {
      setOpen(true);
      onOpen?.();
      return;
    }
    const asked = holdTyping(label, () => void release());
    held.current = asked;
    void load().then((answer) => {
      if (held.current !== asked) return;
      const text = release();
      if (!answer.ok) {
        setFailed(true);
        return;
      }
      // No key can come between the end of the hold and the focus of the
      // dialog, because all of this is one task.
      flushSync(() => {
        setLoaded({ view: answer.value });
        setOpen(true);
      });
      typeInFocusedField(text);
      onOpen?.();
    });
  };
  return {
    View: loaded?.view ?? null,
    open,
    setOpen,
    request,
    failed,
    dismissFailure: () => setFailed(false),
  };
}
