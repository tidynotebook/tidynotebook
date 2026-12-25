/**
 * The switches of the note view that this device holds. Each one starts off.
 */

type Kept = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** A switch that each of its readers follows. With a key, a reload keeps it. */
export function createViewSwitch(key?: string, storage?: () => Kept) {
  let on = false;
  const listeners = new Set<() => void>();
  try {
    on = key !== undefined && storage?.().getItem(key) === 'on';
  } catch {
    /* Device preferences can be unavailable in private browsing. */
  }
  return {
    read: (): boolean => on,
    set: (next: boolean): void => {
      if (next === on) return;
      on = next;
      try {
        if (key !== undefined)
          if (on) storage?.().setItem(key, 'on');
          else storage?.().removeItem(key);
      } catch {
        /* The choice then lives until the page closes. */
      }
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/**
 * Whether the open note shows in focus mode. The frame hides its side regions
 * and the editor makes the other text quiet, so both read this one value. A
 * reload ends it, so a person never opens the app without a sidebar.
 */
export const focusMode = createViewSwitch();
