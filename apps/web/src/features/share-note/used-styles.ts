/**
 * The rules of the stylesheets of the application that one page uses.
 *
 * The page leaves the application, so its styles travel in it. A face that the
 * application loads from its server stays out, and the page shows the face of
 * the device. The reset stays out too, so a heading and a list look as in each
 * document.
 */
/** A state or a part of an element. The name of a class can hold the same words. */
const state =
  /(?<!\\)::?(?:before|after|marker|placeholder|hover|active|focus(?:-visible|-within)?)\b/g;

export function reaches(
  page: Pick<ParentNode, 'querySelector'>,
  selector: string,
): boolean {
  try {
    return page.querySelector(selector.replace(state, '')) !== null;
  } catch {
    return false;
  }
}

function rulesFor(page: ParentNode, rules: CSSRuleList): string {
  return Array.from(rules, (rule) => {
    if (rule instanceof CSSStyleRule)
      return reaches(page, rule.selectorText) ? rule.cssText : '';
    if (
      rule instanceof CSSLayerStatementRule ||
      rule instanceof CSSPropertyRule
    )
      return rule.cssText;
    if (!(rule instanceof CSSGroupingRule)) return '';
    if (rule instanceof CSSLayerBlockRule && rule.name === 'base') return '';
    const kept = rulesFor(page, rule.cssRules);
    return kept === ''
      ? ''
      : `${rule.cssText.slice(0, rule.cssText.indexOf('{'))}{${kept}}`;
  }).join('\n');
}

/** Drops each custom property that no other rule reads, until none is left. */
export function withoutUnusedValues(css: string): string {
  for (let text = css; ;) {
    const read = new Set(
      [...text.matchAll(/var\(\s*(--[\w-]+)/g)].map(([, name]) => name),
    );
    const next = text
      .replace(
        /(?<=[{;\s])(--[\w-]+)\s*:(?:[^;{}()"']|"[^"]*"|'[^']*'|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))*(?:;|(?=\}))/g,
        (whole, name: string) => (read.has(name) ? whole : ''),
      )
      .replace(/@property\s+(--[\w-]+)\s*\{[^}]*\}/g, (whole, name: string) =>
        read.has(name) ? whole : '',
      );
    if (next === text) return text.replace(/\s+/g, ' ');
    text = next;
  }
}

/**
 * Whether a sheet is a file of the application. A browser extension adds its
 * own sheets to the page, as a file of its own or with no file.
 */
export function isOwnSheet(
  { href }: Pick<CSSStyleSheet, 'href'>,
  origin: string,
): boolean {
  return href?.startsWith(`${origin}/`) === true;
}

export function usedStyles(
  page: ParentNode,
  sheets: readonly CSSStyleSheet[],
): string {
  return withoutUnusedValues(
    sheets.map((sheet) => rulesFor(page, sheet.cssRules)).join('\n'),
  );
}
