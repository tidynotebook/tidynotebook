/**
 * Back closes the layer over the page, as Escape does.
 *
 * Android gives Back to a `CloseWatcher`, and the page stays. A watcher works
 * one time, so the next one starts when a layer is still open: a layer under
 * the first one, or a layer that stays to keep typed text. In each other
 * browser Back opens the page before, and the layers over the old page close.
 * No layer has its own entry in the history. Settings and a selected task have
 * their own address, and Back closes them with it.
 */
import { useEffect, useRef, type RefObject } from 'react';

type Layer = { readonly pathname: string; readonly close: () => void };
type BackWatcher = { onclose: (() => void) | null; destroy: () => void };

declare global {
  interface Window {
    readonly CloseWatcher?: new () => BackWatcher;
  }
}

/** The open layers, the newest one last. */
const layers: Layer[] = [];
let watcher: BackWatcher | null = null;
let escapeAt = -Infinity;

const isTouchScreen = (): boolean =>
  window.matchMedia('(hover: none) and (pointer: coarse)').matches;

const onEscape = (event: KeyboardEvent): void => {
  if (event.key === 'Escape') escapeAt = performance.now();
};

function watch(): void {
  if (layers.length === 0 || watcher !== null || !isTouchScreen()) return;
  if (window.CloseWatcher === undefined) return;
  watcher = new window.CloseWatcher();
  watcher.onclose = () => {
    watcher = null;
    // The browser sends Escape of a keyboard here too. A layer reads that key
    // itself, and a list inside the layer can use it first.
    if (performance.now() - escapeAt > 100) layers.at(-1)?.close();
    setTimeout(watch);
  };
}

function leavePage(): void {
  const left = layers.filter(
    ({ pathname }) => pathname !== window.location.pathname,
  );
  for (const layer of left.reverse()) layer.close();
}

/** Adds a layer that Back closes, and answers the end of it. */
export function openLayer(close: () => void): () => void {
  if (layers.length === 0) {
    window.addEventListener('popstate', leavePage);
    window.addEventListener('keydown', onEscape, true);
  }
  const layer = { pathname: window.location.pathname, close };
  layers.push(layer);
  watch();
  return () => {
    layers.splice(layers.indexOf(layer), 1);
    if (layers.length > 0) return;
    window.removeEventListener('popstate', leavePage);
    window.removeEventListener('keydown', onEscape, true);
    watcher?.destroy();
    watcher = null;
  };
}

/** Closes an open layer on Back. Answers the latest close, for other handlers. */
export function useCloseOnBack(
  open: boolean,
  close: () => void,
): Readonly<RefObject<() => void>> {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  }, [close]);
  useEffect(
    () => (open ? openLayer(() => latest.current()) : undefined),
    [open],
  );
  return latest;
}
