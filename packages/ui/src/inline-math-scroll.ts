const interactiveAncestor =
  'a[href], button, label, select, summary, textarea, [role="link"], [role="button"]';

/** An inline formula gets a tab stop only when it needs its own scroll area. */
export function observeInlineMathScroll(
  root: ParentNode,
): (() => void) | undefined {
  const formulas = root.querySelectorAll('.notes-math-inline');
  if (formulas.length === 0) return;

  const update = (formula: Element): void => {
    const scrollable =
      formula.scrollWidth > formula.clientWidth &&
      formula.closest(interactiveAncestor) === null;
    if (scrollable === formula.hasAttribute('tabindex')) return;
    if (scrollable) {
      formula.setAttribute('role', 'region');
      formula.setAttribute('aria-label', 'Inline math');
      formula.setAttribute('tabindex', '0');
    } else {
      formula.removeAttribute('tabindex');
      formula.removeAttribute('aria-label');
      formula.removeAttribute('role');
    }
  };

  formulas.forEach(update);
  if (typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver((entries) => {
    for (const { target } of entries) update(target);
  });
  formulas.forEach((formula) => observer.observe(formula));
  return () => observer.disconnect();
}
