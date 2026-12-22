import { useEffect, useReducer } from 'react';
import {
  initialTreeState,
  treeStateReducer,
  type TreeMessage,
} from '../lib/tree-state.ts';

/** How long the line under the tree states a result. */
const resultMs = 4000;

/** The state of the tree. A result leaves alone, and a problem stays. */
export function useTreeState() {
  const [state, send] = useReducer(treeStateReducer, initialTreeState);
  const { message } = state;
  useEffect(() => {
    if (message?.tone !== 'status') return;
    const timer = globalThis.setTimeout(
      () => send({ kind: 'message', message: null }),
      resultMs,
    );
    return () => globalThis.clearTimeout(timer);
  }, [message]);
  const say = (next: TreeMessage | null): void =>
    send({ kind: 'message', message: next });
  return { state, send, say };
}
