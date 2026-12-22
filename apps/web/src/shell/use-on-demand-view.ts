import { useEffect, useRef, useState } from 'react';
import type { ModuleLoad } from '../lib/module-load.ts';

/**
 * A dialog whose code loads when a person opens it. A load that ends after
 * `owner` changed or the frame left opens nothing.
 */
export function useOnDemandView<T>(
  load: () => Promise<ModuleLoad<T>>,
  owner: string,
  onOpen?: () => void,
) {
  // The view is a component, and a state setter calls a bare function.
  const [loaded, setLoaded] = useState<{ readonly view: T } | null>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = useRef<object | null>(null);
  useEffect(() => {
    current.current = {};
    return () => {
      current.current = null;
    };
  }, [owner]);
  const request = (): void => {
    const asked = current.current;
    setFailed(false);
    void load().then((answer) => {
      if (asked === null || current.current !== asked) return;
      if (!answer.ok) {
        setFailed(true);
        return;
      }
      setLoaded({ view: answer.value });
      setOpen(true);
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
