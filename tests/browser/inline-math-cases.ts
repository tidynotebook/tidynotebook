export const linkedMathPath = 'https://example.com/linked-math';
export const nextLinkPath = 'https://example.com/next';
export const shortFormulaLine = 'Before $x$ after';
export const linkedFormulaLine = `[Linked $${String.raw`\text{${'Unbroken'.repeat(24)}}`}$](${linkedMathPath})`;

export function shortMathStaysOnOneLine(formula: Element | null): boolean {
  const line = formula?.closest('p, .cm-line');
  if (!formula || !line || formula.hasAttribute('tabindex')) return false;
  const words = (text: string): DOMRect | undefined => {
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const start = node.textContent?.indexOf(text) ?? -1;
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + text.length);
      return range.getBoundingClientRect();
    }
    return undefined;
  };
  const before = words('Before');
  const after = words('after');
  const math = formula.getBoundingClientRect();
  return (
    before !== undefined &&
    after !== undefined &&
    Math.abs(before.top - after.top) <= 1 &&
    math.top < before.bottom &&
    math.bottom > before.top &&
    math.left >= before.right &&
    math.right <= after.left
  );
}
