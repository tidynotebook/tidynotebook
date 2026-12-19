import { type ScrollEdges, scrollEdgesFrom } from './scroll-edges.ts';

export function observeScrollEdges(
  root: HTMLElement,
  start: HTMLElement,
  end: HTMLElement,
  change: (edges: ScrollEdges) => void,
): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => {};
  let hidden: ScrollEdges = { start: false, end: false };
  const observer = new IntersectionObserver(
    (entries) => {
      hidden = scrollEdgesFrom(hidden, entries, start, end);
      change({ ...hidden });
    },
    { root, threshold: [1] },
  );
  observer.observe(start);
  observer.observe(end);
  return () => observer.disconnect();
}

const edgeOwners = new WeakMap<
  HTMLElement,
  Map<HTMLElement, { hidden: boolean; overflow: boolean }>
>();

export function ownScrollEdge(
  edge: HTMLElement | undefined,
  root: HTMLElement,
  hidden: boolean,
): () => void {
  if (!edge) return () => {};
  const owners =
    edgeOwners.get(edge) ??
    new Map<HTMLElement, { hidden: boolean; overflow: boolean }>();
  edgeOwners.set(edge, owners);
  const overflow =
    root.getBoundingClientRect().height > 0 &&
    root.scrollHeight > root.clientHeight + 1;
  owners.set(root, { hidden: hidden && overflow, overflow });
  const update = () => {
    const hidden = [...owners.values()].some((owner) => owner.hidden);
    edge.toggleAttribute(
      'data-scroll-overflow',
      [...owners.values()].some((owner) => owner.overflow),
    );
    edge.setAttribute('data-scroll-hidden', String(hidden));
    edge.toggleAttribute(
      edge.dataset.scrollEdge === 'above'
        ? 'data-edge-bottom'
        : 'data-edge-top',
      hidden,
    );
  };
  update();
  return () => {
    owners.delete(root);
    update();
  };
}
