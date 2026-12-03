import { uiTypeRoles } from '../../tools/ui-type-roles.ts';
/** Visual parity records use text and accessible names, not wrapper depth. */
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import type { Page } from './browser.ts';
export async function captureSurface(
  page: Page,
  name: string,
  folder: string,
): Promise<void> {
  mkdirSync(folder, { recursive: true });
  const geometry = await page.evaluate((scope) => {
    const counts = new Map<string, number>();
    return [
      ...(scope
        ? (document.querySelector(scope) ?? document)
        : document
      ).querySelectorAll(
        'h1,h2,h3,label,button,a,input,select,textarea,[role=treeitem],[role=switch],[data-tree-name],header,footer,main,nav,[role=dialog]',
      ),
    ]
      .filter(
        (e) =>
          e.checkVisibility({ visibilityProperty: true }) &&
          e.getBoundingClientRect().width > 0,
      )
      .map((e) => {
        const text = (
          e.getAttribute('aria-label') ??
          e.getAttribute('data-tree-name') ??
          (e instanceof HTMLInputElement ? e.id : e.textContent) ??
          ''
        )
          .trim()
          .replace(/\s+/g, ' ')
          .replace(/\b\d+ (minutes?|hours?|days?) ago\b/g, 'TIME')
          .slice(0, 160);
        const base = `${e.tagName}:${e.getAttribute('role') ?? ''}:${text}`,
          index = counts.get(base) ?? 0;
        counts.set(base, index + 1);
        const r = e.getBoundingClientRect();
        let contentX: number | null = null;
        const walker = document.createTreeWalker(
          e,
          NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
        );
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (
            node instanceof Element &&
            !node.checkVisibility({
              visibilityProperty: true,
              opacityProperty: true,
            })
          )
            continue;
          if (node instanceof SVGElement && node.tagName === 'svg') {
            contentX = node.getBoundingClientRect().left;
            break;
          }
          if (
            node.nodeType !== Node.TEXT_NODE ||
            !node.textContent?.trim() ||
            !node.parentElement?.checkVisibility({
              visibilityProperty: true,
              opacityProperty: true,
            }) ||
            node.parentElement.closest('.sr-only,svg')
          )
            continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const textBox = range.getClientRects()[0];
          if (textBox?.width) {
            contentX = textBox.left;
            break;
          }
        }
        return {
          key: `${base}:${index}`,
          text,
          x: r.x,
          y: r.y,
          width: r.width,
          height: r.height,
          contentX,
          surface: getComputedStyle(e).backgroundColor,
          current:
            e.getAttribute('aria-current') ?? e.getAttribute('aria-pressed'),
        };
      });
  }, process.env.DS1_SCOPE ?? '');
  writeFileSync(`${folder}/${name}.json`, JSON.stringify(geometry, null, 2));
  await page.screenshot({
    path: `${folder}/${name}.png`,
    animations: 'disabled',
  });
}
type Geometry = {
  key: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  contentX?: number | null;
  surface?: string;
  current?: string | null;
};
function isGeometry(value: unknown): value is Geometry {
  if (!value || typeof value !== 'object') return false;
  return (
    'key' in value &&
    typeof value.key === 'string' &&
    'text' in value &&
    typeof value.text === 'string' &&
    (!('contentX' in value) ||
      value.contentX === null ||
      (typeof value.contentX === 'number' &&
        Number.isFinite(value.contentX))) &&
    (!('surface' in value) || typeof value.surface === 'string') &&
    (!('current' in value) ||
      value.current === null ||
      typeof value.current === 'string') &&
    ['x', 'y', 'width', 'height'].every(
      (name) =>
        typeof Reflect.get(value, name) === 'number' &&
        Number.isFinite(Reflect.get(value, name)),
    )
  );
}
function readGeometry(file: string): Geometry[] {
  const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(data)) throw Error('A parity record must be a list');
  const entries: unknown[] = data;
  if (!entries.every(isGeometry))
    throw Error('A parity record must contain finite geometry');
  return entries;
}
export function compareSurface(before: string, after: string) {
  if (!existsSync(before) || !existsSync(after))
    throw Error('Both parity records are required');
  const old = new Map(readGeometry(before).map((item) => [item.key, item]));
  const changes: {
    key: string;
    before: Geometry;
    after: Geometry;
    delta: number;
  }[] = [];
  for (const next of readGeometry(after)) {
    const previous = old.get(next.key);
    if (!previous || !previous.height || !next.height) continue;
    const delta = Math.max(
      typeof next.contentX === 'number' && typeof previous.contentX === 'number'
        ? Math.abs(next.contentX - previous.contentX)
        : 0,
      previous.surface !== undefined && next.surface !== previous.surface
        ? 2
        : 0,
      previous.current !== undefined && next.current !== previous.current
        ? 2
        : 0,
      ...(['x', 'y', 'width', 'height'] as const).map((p) =>
        Math.abs(next[p] - previous[p]),
      ),
    );
    if (delta > 1)
      changes.push({ key: next.key, before: previous, after: next, delta });
  }
  return changes;
}

/** The query field owns space inside its row edge, separate from list gaps. */
export async function auditSearchInput(page: Page) {
  const body = uiTypeRoles.body;
  if (!body) throw new Error('Missing body role.');
  return page.evaluate((line) => {
    const issues: {
      kind: string;
      actual: number;
      expected: number;
      text: string;
    }[] = [];
    const input = document.querySelector(
      'input[role="combobox"][aria-controls="command-palette-list"]',
    );
    if (!(input instanceof HTMLInputElement) || !input.checkVisibility())
      return { issues, geometry: null };
    const row = input.closest('[data-scroll-edge="above"]');
    if (!row) throw Error('The search input needs its row edge');
    const coarse = matchMedia('(pointer:coarse)').matches;
    const field = input.getBoundingClientRect();
    const frame = row.getBoundingClientRect();
    const style = getComputedStyle(input);
    const edge = getComputedStyle(row, '::before');
    const check = (kind: string, actual: number, expected: number) => {
      if (!Number.isFinite(actual) || Math.abs(actual - expected) > 0.1)
        issues.push({ kind, actual, expected, text: 'Search query' });
    };
    const top = parseFloat(style.paddingTop);
    const bottom = parseFloat(style.paddingBottom);
    const target = coarse ? (innerWidth < 768 ? 44 : 40) : 32;
    const padding = (target - line) / 2;
    check('query field target height', field.height, target);
    check('query inner top padding', top, padding);
    check('query inner bottom padding', bottom, padding);
    check('query inner padding symmetry', top, bottom);
    check('query row top', field.top, frame.top);
    check('query row bottom at divider', field.bottom, frame.bottom);
    check('query divider bottom', parseFloat(edge.bottom), 0);
    check('query divider width', parseFloat(edge.borderBottomWidth), 1);
    if (edge.position !== 'absolute')
      issues.push({
        kind: 'query divider outside layout',
        actual: 0,
        expected: 1,
        text: 'Search query',
      });
    const lineHeight = parseFloat(style.lineHeight);
    const lineInset = (field.height - lineHeight) / 2;
    if (!Number.isFinite(lineInset) || lineInset < bottom)
      issues.push({
        kind: 'query text line to divider inset',
        actual: lineInset,
        expected: bottom,
        text: 'Search query',
      });
    return {
      issues,
      geometry: {
        coarse,
        fieldHeight: field.height,
        rowHeight: frame.height,
        paddingTop: top,
        paddingBottom: bottom,
        lineHeight,
        lineInset,
        dividerBottom: parseFloat(edge.bottom),
        dividerOpacity: Number(edge.opacity),
        focused: document.activeElement === input,
      },
    };
  }, body.line);
}

/** Every composed surface uses the same measured contract. */
export async function auditComposition(page: Page) {
  const result = await page.evaluate(() => {
    const coarse = matchMedia('(pointer:coarse)').matches,
      issues: {
        kind: string;
        text: string;
        actual: number;
        expected: number;
      }[] = [];
    const visible = (e: Element) =>
      e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
      !e.closest('[inert]') &&
      e.getBoundingClientRect().width > 0 &&
      e.getBoundingClientRect().height > 0;
    const check = (
      e: Element,
      kind: string,
      actual: number,
      expected: number,
      tolerance = 1,
    ) => {
      if (!Number.isFinite(actual) || Math.abs(actual - expected) > tolerance)
        issues.push({
          kind,
          text: (e.getAttribute('aria-label') ?? e.textContent ?? '')
            .trim()
            .slice(0, 80),
          actual,
          expected,
        });
    };
    const step = (e: Element, name: string): number | undefined => {
      const raw = e.getAttribute(`data-ui-${name}`);
      if (raw === null) return undefined;
      const data: unknown = JSON.parse(raw);
      if (typeof data === 'number') return data * 4;
      if (data && typeof data === 'object') {
        const value: unknown = Reflect.get(data, coarse ? 'coarse' : 'fine');
        if (typeof value === 'number') return value * 4;
      }
      throw Error('Invalid component spacing contract');
    };
    const layouts = [...document.querySelectorAll('[data-ui-layout]')].filter(
      visible,
    );
    for (const e of layouts) {
      const s = getComputedStyle(e),
        pad = step(e, 'pad'),
        x = step(e, 'padx') ?? pad,
        y = step(e, 'pady') ?? pad,
        before = Number(e.getAttribute('data-window-before') ?? 0),
        after = Number(e.getAttribute('data-window-after') ?? 0);
      check(e, 'nonnegative virtual start', Math.min(before, 0), 0);
      check(e, 'nonnegative virtual end', Math.min(after, 0), 0);
      check(
        e,
        'symmetric horizontal padding',
        parseFloat(s.paddingLeft),
        parseFloat(s.paddingRight),
      );
      check(
        e,
        'symmetric vertical padding',
        parseFloat(s.paddingTop) - before,
        parseFloat(s.paddingBottom) - after,
      );
      if (x !== undefined) {
        check(e, 'horizontal inset', parseFloat(s.paddingLeft), x);
        check(e, 'right inset', parseFloat(s.paddingRight), x);
      }
      if (y !== undefined) {
        check(e, 'vertical inset', parseFloat(s.paddingTop) - before, y);
        check(e, 'bottom inset', parseFloat(s.paddingBottom) - after, y);
      }
      const gap = step(e, 'gap'),
        gx = step(e, 'gapx') ?? gap,
        gy = step(e, 'gapy') ?? gap;
      if (gx !== undefined) check(e, 'column gap', parseFloat(s.columnGap), gx);
      if (gy !== undefined) check(e, 'row gap', parseFloat(s.rowGap), gy);
    }
    for (const item of document.querySelectorAll(
      '[data-menu-input="pointer"]:focus',
    )) {
      const style = getComputedStyle(item);
      check(
        item,
        'pointer menu focus ring',
        style.outlineStyle === 'none' || parseFloat(style.outlineWidth) === 0
          ? 1
          : 0,
        1,
        0,
      );
    }
    for (const close of [
      ...document.querySelectorAll(
        '.ui-settings-heading [aria-label="Close Settings"],.ui-sheet-header button[aria-label^="Close"]',
      ),
    ].filter(visible)) {
      check(
        close,
        'right Close slot',
        close
          .closest('[data-header-slot]')
          ?.getAttribute('data-header-slot') === 'trailing'
          ? 1
          : 0,
        1,
        0,
      );
      const closeGlyph = close.querySelector('svg');
      const header = close.closest('header');
      if (!coarse || header === null) continue;

      for (const target of [
        ...header.querySelectorAll('button,a[href]'),
      ].filter(visible)) {
        const targetBox = target.getBoundingClientRect();
        check(
          target,
          'header target past left viewport edge',
          Math.min(0, targetBox.left),
          0,
        );
        check(
          target,
          'header target past right viewport edge',
          Math.max(0, targetBox.right - innerWidth),
          0,
        );
        check(
          target,
          'header target past top viewport edge',
          Math.min(0, targetBox.top),
          0,
        );
        check(
          target,
          'header target past bottom viewport edge',
          Math.max(0, targetBox.bottom - innerHeight),
          0,
        );
      }

      const leading = header.querySelector('[data-header-slot="leading"]');
      const leadingGlyph = leading?.querySelector('svg');
      const headerBox = header.getBoundingClientRect();
      const slot = leading?.getBoundingClientRect();
      const glyph = closeGlyph?.getBoundingClientRect();
      const compact = header.getAttribute('data-sheet-title-align') === 'start';
      check(
        close,
        'sheet header has glyph slots',
        glyph && (compact || slot) ? 1 : 0,
        1,
        0,
      );
      if (header.matches('.ui-sheet-header') && glyph)
        check(
          close,
          'sheet Close glyph inset',
          headerBox.right - glyph.right,
          parseFloat(getComputedStyle(header).paddingRight),
        );
      if (slot && glyph) {
        // A sheet with no Back keeps its leading glyph slot empty.
        const left =
          leadingGlyph && visible(leadingGlyph)
            ? leadingGlyph.getBoundingClientRect().left
            : slot.left + (slot.width - glyph.width) / 2;
        check(
          close,
          'sheet header glyph insets match',
          headerBox.right - glyph.right,
          left - headerBox.left,
        );
      }
    }
    for (const dialog of [
      ...document.querySelectorAll('[data-dialog-inset]'),
    ].filter(visible)) {
      const box = dialog.getBoundingClientRect(),
        style = getComputedStyle(dialog);
      for (const padding of [
        style.paddingTop,
        style.paddingBottom,
        style.paddingLeft,
        style.paddingRight,
      ])
        check(dialog, 'dialog inset', parseFloat(padding), 24);
      check(
        dialog,
        'dialog viewport center',
        box.top + box.height / 2,
        innerHeight / 2,
      );
      const scrim = dialog.closest('[data-notes-dialog-root]');
      if (scrim)
        check(
          dialog,
          'dialog scrim semantics',
          ['transparent', 'rgba(0, 0, 0, 0)'].includes(
            getComputedStyle(scrim).backgroundColor,
          )
            ? 0
            : 1,
          1,
          0,
        );
      const body = dialog.querySelector('.ui-scroll-region'),
        footer = dialog.querySelector('.ui-dialog-footer');
      for (const region of [body, footer])
        if (region && visible(region))
          check(
            region,
            'dialog nested inset',
            parseFloat(getComputedStyle(region).paddingLeft),
            0,
          );
    }
    for (const column of [
      ...document.querySelectorAll('[data-form-column]'),
    ].filter(visible)) {
      const fields = [
        ...column.querySelectorAll(
          'input:not([type=checkbox]),select,textarea',
        ),
      ].filter(visible);
      const edge = column.getBoundingClientRect();
      if (!coarse)
        check(column, 'form maximum width', Math.max(0, edge.width - 512), 0);
      for (const field of fields) {
        if (field.closest('[data-short-field]')) continue;
        // A picker may have a search field in one grid cell and a preview
        // beside it. Its field follows that cell, not the whole dialog.
        const grid = field.closest('[data-ui-layout="grid"]');
        const cell =
          grid && column.contains(grid)
            ? [...grid.children].find((child) => child.contains(field))
            : undefined;
        const fieldEdge =
          cell && !field.closest('[data-field-pair]')
            ? cell.getBoundingClientRect()
            : edge;
        // A native select sits inside the shared bordered field with its
        // chevron. Compare the field frame, not its inset text control.
        const box = (
          field.closest('.ui-field') ?? field
        ).getBoundingClientRect();
        check(field, 'form left edge', box.left, fieldEdge.left);
        const pair = field.closest('[data-field-pair]');
        if (!pair) check(field, 'form right edge', box.right, fieldEdge.right);
      }
    }
    const sidePanel = document.querySelector(
      '[aria-label="Note outline and inbound links"]',
    );
    if (sidePanel && visible(sidePanel)) {
      const style = getComputedStyle(sidePanel);
      for (const padding of [
        style.paddingTop,
        style.paddingBottom,
        style.paddingLeft,
        style.paddingRight,
      ])
        check(
          sidePanel,
          'note panel inset',
          parseFloat(padding),
          coarse ? 12 : 8,
        );
      check(
        sidePanel,
        'note panel group gap',
        parseFloat(style.gap),
        coarse ? 12 : 8,
      );
      for (const header of sidePanel.querySelectorAll('[aria-expanded]'))
        if (visible(header))
          check(
            header,
            'note panel tree header',
            header.getBoundingClientRect().height,
            coarse ? 36 : 28,
          );
    }
    const searchScope = document.querySelector('[data-search-scope]');
    const searchGroup = document.querySelector(
      '#command-palette-list [role=presentation]',
    );
    if (
      searchScope &&
      searchGroup &&
      visible(searchScope) &&
      visible(searchGroup)
    )
      check(
        searchGroup,
        'search scope group gap',
        searchGroup.getBoundingClientRect().top -
          searchScope.getBoundingClientRect().bottom +
          (searchGroup.closest('#command-palette-list')?.scrollTop ?? 0),
        matchMedia('(max-width: 1023px) and (pointer: coarse)').matches
          ? 16
          : 24,
      );
    const rows = [...document.querySelectorAll('[data-ui-row]')].filter(
        visible,
      ),
      edges = new Map<Element, number>();
    for (const e of rows) {
      const s = getComputedStyle(e),
        r = e.getBoundingClientRect(),
        density = e.getAttribute('data-ui-row'),
        setting = density === 'setting',
        y = setting
          ? 12
          : coarse
            ? e.hasAttribute('data-ui-owned-target')
              ? 0
              : innerWidth < 768
                ? 12
                : 10
            : 4,
        x = e.classList.contains('ui-content-row')
          ? 0
          : setting
            ? coarse
              ? 16
              : 0
            : coarse
              ? 12
              : 8;
      for (const copy of [
        e,
        ...e.querySelectorAll(
          '.ui-settings-copy,.ui-settings-copy > span,.ui-settings-copy > p',
        ),
      ].filter(visible)) {
        check(
          copy,
          'row text alignment',
          getComputedStyle(copy).textAlign === 'left' ? 1 : 0,
          1,
          0,
        );
      }
      check(e, 'row vertical inset', parseFloat(s.paddingTop), y);
      check(e, 'row bottom inset', parseFloat(s.paddingBottom), y);
      check(e, 'row left inset', parseFloat(s.paddingLeft), x);
      check(e, 'row right inset', parseFloat(s.paddingRight), x);
      const children = [...e.children].filter(
        (c) => visible(c) && getComputedStyle(c).position !== 'absolute',
      );
      if (children.length) {
        const top = Math.min(
            ...children.map((c) => c.getBoundingClientRect().top),
          ),
          bottom = Math.max(
            ...children.map((c) => c.getBoundingClientRect().bottom),
          );
        check(e, 'visible vertical symmetry', top - r.top, r.bottom - bottom);
      }
      const copy = e.querySelector('[data-setting-text],.ui-settings-copy'),
        control = e.querySelector(
          '[data-setting-control],.ui-settings-control',
        );
      if (copy && control) {
        const a = copy.getBoundingClientRect(),
          b = control.getBoundingClientRect();
        check(e, 'row control center', a.y + a.height / 2, b.y + b.height / 2);
      }
      const label = e.querySelector('[data-setting-label]'),
        help = e.querySelector('[data-setting-help]');
      if (label && help && visible(help))
        check(
          e,
          'label help gap',
          help.getBoundingClientRect().top -
            label.getBoundingClientRect().bottom,
          2,
        );
      const card = e.closest('[data-ui-card]');
      if (card) {
        const edge = r.left + x,
          old = edges.get(card);
        if (old !== undefined) check(e, 'one card content edge', edge, old);
        else edges.set(card, edge);
      }
    }
    for (const e of [...document.querySelectorAll('.ui-button')].filter(
      visible,
    )) {
      const s = getComputedStyle(e),
        r = e.getBoundingClientRect(),
        parts = e.classList,
        icon = parts.contains('ui-icon-button');
      const compact =
        parts.contains('h-7') ||
        parts.contains('h-compact-control') ||
        parts.contains('size-compact-control');
      const expected = coarse
        ? innerWidth < 768
          ? 44
          : 40
        : compact
          ? 28
          : 32;
      check(e, 'control height', r.height, expected);
      if (!icon) {
        // Compact controls keep a large transparent target around a smaller
        // painted span. The fill owns the visual side padding.
        const fill =
          parts.contains('group') && parts.contains('bg-transparent')
            ? e.firstElementChild
            : null;
        const paddingStyle = fill ? getComputedStyle(fill) : s;
        if (fill) {
          check(
            e,
            'compact target left inset',
            parseFloat(s.paddingLeft),
            coarse ? 16 : 12,
          );
          check(
            e,
            'compact target right inset',
            parseFloat(s.paddingRight),
            coarse ? 16 : 12,
          );
        }
        const side = fill ? 8 : coarse ? 16 : compact ? 8 : 12;
        check(
          e,
          'text button left inset',
          parseFloat(paddingStyle.paddingLeft),
          side,
        );
        check(
          e,
          'text button right inset',
          parseFloat(paddingStyle.paddingRight),
          side,
        );
      } else {
        const inset =
          e.hasAttribute('data-row-disclosure') && !coarse
            ? 4
            : coarse &&
                innerWidth >= 768 &&
                e.hasAttribute('data-toolbar-leading')
              ? 2
              : 0;
        check(e, 'icon button left inset', parseFloat(s.paddingLeft), inset);
        check(e, 'icon button right inset', parseFloat(s.paddingRight), 0);
      }
    }
    for (const e of [...document.querySelectorAll('.ui-field-group')].filter(
      visible,
    )) {
      const label = e.querySelector(':scope > label:not(.sr-only)'),
        field = e.querySelector('input,textarea,select');
      if (!field || !visible(field)) continue;
      if (label && visible(label)) {
        check(
          e,
          'label to field',
          field.getBoundingClientRect().top -
            label.getBoundingClientRect().bottom,
          8,
        );
        check(
          e,
          'label field type size',
          parseFloat(getComputedStyle(label).fontSize),
          parseFloat(getComputedStyle(field).fontSize),
        );
      }
      if (!field.matches('textarea')) {
        const surface =
          field.matches('select') &&
          field.parentElement?.classList.contains('ui-field')
            ? field.parentElement
            : field;
        check(
          e,
          'field height',
          surface.getBoundingClientRect().height,
          coarse ? 44 : 32,
        );
      }
      const help = e.querySelector('[id$="-hint"],[id$="-error"]');
      if (help && visible(help))
        check(
          e,
          'field help gap',
          help.getBoundingClientRect().top -
            field.getBoundingClientRect().bottom,
          4,
        );
    }
    return { issues, counts: { layouts: layouts.length, rows: rows.length } };
  });
  result.issues.push(...(await auditContentParity(page)).issues);
  result.issues.push(...(await auditSearchInput(page)).issues);
  return result;
}

/** Selected surfaces and visible leading content must match their semantic owner. */
export async function auditContentParity(page: Page) {
  return page.evaluate(() => {
    const issues: {
      kind: string;
      text: string;
      actual: number;
      expected: number;
    }[] = [];
    const measurements: {
      kind: string;
      text: string;
      actual: number;
      expected: number;
    }[] = [];
    const visible = (e: Element) =>
      e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
      e.getBoundingClientRect().width > 0 &&
      e.getBoundingClientRect().height > 0 &&
      !e.closest('[inert],.sr-only');
    const firstX = (e: Element): number | null => {
      const walker = document.createTreeWalker(
        e,
        NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
      );
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (
          node instanceof SVGElement &&
          node.tagName === 'svg' &&
          visible(node)
        )
          return node.getBoundingClientRect().left;
        if (
          node.nodeType !== Node.TEXT_NODE ||
          !node.textContent?.trim() ||
          !node.parentElement ||
          !visible(node.parentElement) ||
          node.parentElement.closest('svg')
        )
          continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const rect = range.getClientRects()[0];
        if (rect?.width) return rect.left;
      }
      return null;
    };
    const check = (
      e: Element,
      kind: string,
      actual: number,
      expected: number,
    ) => {
      const item = {
        kind,
        text: (e.getAttribute('aria-label') ?? e.textContent ?? '')
          .trim()
          .slice(0, 80),
        actual,
        expected,
      };
      measurements.push(item);
      if (
        !Number.isFinite(actual) ||
        Math.abs(actual - expected) >
          (kind.includes('surface') || kind.includes('semantics') ? 0 : 1)
      )
        issues.push(item);
    };
    const lineCount = (element: Element): number => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return new Set(Array.from(range.getClientRects(), ({ top }) => top)).size;
    };
    const noteTitle = document.querySelector('[data-note-header-title]');
    const header = noteTitle?.closest('header');
    if (
      noteTitle &&
      header &&
      !header.closest('[inert]') &&
      matchMedia('(pointer: coarse) and (width < 48rem)').matches
    ) {
      const style = getComputedStyle(noteTitle);
      check(
        noteTitle,
        'note header single line semantics',
        Number(style.whiteSpace === 'nowrap'),
        1,
      );
      check(
        noteTitle,
        'note header ellipsis semantics',
        Number(
          style.textOverflow === 'ellipsis' &&
            (style.overflowX === 'hidden' || style.overflowX === 'clip'),
        ),
        1,
      );
      check(
        noteTitle,
        'note header has title space semantics',
        Number(noteTitle.getBoundingClientRect().width >= 16),
        1,
      );
      if (!(noteTitle instanceof HTMLInputElement)) {
        check(
          noteTitle,
          'note header rendered lines semantics',
          lineCount(noteTitle),
          1,
        );
      }
      const actions = [...header.querySelectorAll('button')].filter(
        (button) =>
          /^(Note actions$|Search$|Account:)/.test(
            button.getAttribute('aria-label') ?? '',
          ) && visible(button),
      );
      const gap = parseFloat(getComputedStyle(header).columnGap);
      let preceding: DOMRect | undefined;
      for (const button of actions) {
        const rect = button.getBoundingClientRect();
        check(
          button,
          'note header touch target semantics',
          Number(
            rect.width >= 44 &&
              rect.height >= 44 &&
              rect.left >= 0 &&
              rect.right <= innerWidth,
          ),
          1,
        );
        if (preceding)
          check(
            button,
            'note header action gap',
            rect.left - preceding.right,
            gap,
          );
        preceding = rect;
      }
    }
    const ellipsis = (element: Element) => {
      const style = getComputedStyle(element);
      return (
        style.whiteSpace === 'nowrap' &&
        style.textOverflow === 'ellipsis' &&
        style.overflowX === 'hidden'
      );
    };
    for (const email of [
      ...document.querySelectorAll('[data-member-email]'),
    ].filter(visible)) {
      check(email, 'member email has one line semantics', lineCount(email), 1);
      check(
        email,
        'member email has ellipsis semantics',
        Number(ellipsis(email)),
        1,
      );
    }
    for (const name of [
      ...document.querySelectorAll('[data-settings-workspace-name]'),
    ].filter(visible)) {
      const heading = name.closest('h3');
      if (!heading) continue;
      const right =
        heading.getBoundingClientRect().right -
        parseFloat(getComputedStyle(heading).paddingRight);
      check(
        name,
        'workspace heading has ellipsis semantics',
        Number(ellipsis(name)),
        1,
      );
      check(
        name,
        'workspace heading stays inside navigation semantics',
        Number(name.getBoundingClientRect().right <= right + 1),
        1,
      );
    }
    const memberColors = new Set<string>();
    let trailingEdge: number | undefined;
    for (const row of [
      ...document.querySelectorAll('[data-member-row]'),
    ].filter(visible)) {
      const avatar = row.querySelector('[data-presence-slot]');
      if (avatar) {
        const color = getComputedStyle(avatar).backgroundColor;
        check(
          row,
          'workspace member color is distinct semantics',
          Number(!memberColors.has(color) && color !== 'rgba(0, 0, 0, 0)'),
          1,
        );
        memberColors.add(color);
      }
      const control = row.querySelector('[data-setting-control]');
      if (!control) continue;
      const button = [...control.querySelectorAll('button')]
        .filter(visible)
        .at(-1);
      const mark =
        button?.querySelector('svg') ?? button ?? control.lastElementChild;
      if (!mark) continue;
      const right = control.getBoundingClientRect().right;
      trailingEdge ??= right;
      check(
        row,
        'members share one trailing edge',
        mark.getBoundingClientRect().right,
        trailingEdge,
      );
    }
    for (const menu of [
      ...document.querySelectorAll('[role=menu][aria-label^="Workspace:"]'),
    ].filter(visible)) {
      const captions = [
        ...menu.querySelectorAll('[data-menu-label] > span:first-child'),
      ].filter(visible);
      const first = captions[0]?.getBoundingClientRect().left;
      if (first === undefined) continue;
      for (const caption of captions) {
        check(
          caption,
          'workspace menu label edge',
          caption.getBoundingClientRect().left,
          first,
        );
        if (caption instanceof HTMLElement)
          check(
            caption,
            'workspace menu label fits or has ellipsis semantics',
            Number(
              caption.scrollWidth <= caption.clientWidth + 1 ||
                ellipsis(caption),
            ),
            1,
          );
      }
    }
    const viewerNotice = document.querySelector('[data-viewer-notice]');
    if (
      viewerNotice &&
      visible(viewerNotice) &&
      matchMedia('(pointer: coarse)').matches
    )
      check(
        viewerNotice,
        'viewer notice top inset',
        parseFloat(getComputedStyle(viewerNotice).paddingTop),
        8,
      );
    const removeTitle = document.getElementById(
      'remove-workspace-member-title',
    );
    const removeText = document.getElementById(
      'remove-workspace-member-detail',
    );
    if (
      removeTitle &&
      removeText &&
      visible(removeTitle) &&
      matchMedia('(min-width: 64rem)').matches
    ) {
      check(
        removeTitle,
        'member removal has no title divider semantics',
        Number(!removeTitle.hasAttribute('data-scroll-edge')),
        1,
      );
      check(
        removeText,
        'member removal content edge',
        removeText.getBoundingClientRect().left,
        removeTitle.getBoundingClientRect().left,
      );
    }
    for (const list of [
      ...document.querySelectorAll(
        '.ui-page-column ul,.ui-page-column ol,#command-palette-list',
      ),
    ].filter(visible)) {
      const pageColumn = list.closest('.ui-page-column');
      const owner = pageColumn ?? list;
      const edge =
        owner.getBoundingClientRect().left +
        parseFloat(getComputedStyle(owner).paddingLeft);
      for (const li of list.children) {
        if (!visible(li)) continue;
        const row = li.querySelector(':scope > a,:scope > button') ?? li;
        const x = firstX(row);
        if (x !== null) check(row, 'page row content edge', x, edge);
      }
    }
    for (const row of [...document.querySelectorAll('.ui-content-row')].filter(
      visible,
    )) {
      const box = row.getBoundingClientRect(),
        painted = getComputedStyle(row, '::before');
      const pad = matchMedia('(pointer:coarse)').matches ? 12 : 8;
      check(row, 'row fill left extent', parseFloat(painted.left), -pad);
      check(row, 'row fill right extent', parseFloat(painted.right), -pad);
      const menu = row.closest('[role="menu"]');
      const at = (x: number) =>
        document
          .elementsFromPoint(x, box.top + box.height / 2)
          .find((element) => {
            const layer = element.closest('[role="menu"]');
            return !layer || layer === menu;
          });
      const hit = at(box.left - pad / 2);
      const center = at(box.left + box.width / 2);
      if (center && row.contains(center))
        check(
          row,
          'row gutter hit semantics',
          hit && row.contains(hit) ? 1 : 0,
          1,
        );
    }
    for (const body of [
      ...document.querySelectorAll('[data-disclosure-content]'),
    ].filter(visible)) {
      const header = document.getElementById(
        body.getAttribute('data-disclosure-content') ?? '',
      );
      const label = header?.querySelector(':scope > span:last-child');
      const edge = label && visible(label) ? firstX(label) : null;
      if (edge !== null)
        check(
          body,
          'disclosure content edge',
          body.getBoundingClientRect().left,
          edge,
        );
      for (const text of [...body.querySelectorAll(':scope > p')].filter(
        visible,
      )) {
        const x = firstX(text);
        if (edge !== null && x !== null)
          check(text, 'disclosure text edge', x, edge);
      }
    }
    const title = document.querySelector('#notes-outline > span:last-child');
    if (title && visible(title)) {
      const edge = firstX(title);
      if (edge !== null)
        for (const row of [
          ...document.querySelectorAll(
            '#notes-outline-panel button,#notes-outline-panel [data-outline-level]',
          ),
        ].filter(visible)) {
          const x = firstX(row),
            level = Number(row.getAttribute('data-outline-level') ?? 1);
          if (x !== null)
            check(row, 'outline content edge', x, edge + (level - 1) * 20);
        }
    }
    for (const count of [
      ...document.querySelectorAll('[data-note-word-count]'),
    ].filter(visible)) {
      const panel = count.closest('aside');
      const menu = count.closest('[role=menu]');
      const x = firstX(count);
      if (x === null) continue;
      const siblings = panel ?? menu;
      const label =
        siblings === null
          ? undefined
          : [
              ...siblings.querySelectorAll(
                panel === null
                  ? '[data-menu-label]'
                  : '[data-disclosure-label]',
              ),
            ].find(visible);
      const edge = label === undefined ? null : firstX(label);
      check(
        count,
        panel === null
          ? 'note actions word count label edge'
          : 'note panel word count label edge',
        x,
        edge ?? Number.NaN,
      );
    }
    const probe = document.createElement('span');
    probe.className = 'bg-active';
    document.body.append(probe);
    const active = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const allNotes = [
      ...document.querySelectorAll('#notes-sidebar .ui-sidebar-tree-items a'),
    ].find((item) => item.textContent?.trim() === 'All notes');
    if (allNotes && visible(allNotes)) {
      const row = allNotes.closest('.ui-sidebar-row');
      if (row)
        check(
          row,
          'All notes current surface semantics',
          getComputedStyle(row).backgroundColor === active ? 1 : 0,
          allNotes.getAttribute('aria-current') === 'page' ? 1 : 0,
        );
    }
    const selected = [
      ...document.querySelectorAll(
        '[aria-label="Sidebar views"] [aria-current],[aria-label="Sidebar views"] [aria-pressed="true"],nav [aria-current],.ui-settings-nav-row[aria-current],.ui-account-card[aria-current]',
      ),
    ].filter(visible);
    for (const item of new Set(selected)) {
      if (item.closest('[aria-label="Sidebar views"]'))
        check(
          item,
          'rail current semantics',
          item.hasAttribute('aria-current') ? 1 : 0,
          1,
        );
      let surface: Element | null =
        item.querySelector(':scope > .ui-sidebar-row') ?? item;
      let color = getComputedStyle(surface).backgroundColor;
      while (surface && ['transparent', 'rgba(0, 0, 0, 0)'].includes(color)) {
        surface = surface.parentElement;
        if (surface) color = getComputedStyle(surface).backgroundColor;
      }
      check(item, 'selected navigation surface', color === active ? 1 : 0, 1);
    }
    return { issues, measurements };
  });
}

/** A hover fill contains both content edges with symmetric, positive padding. */
export async function auditHoverPadding(page: Page) {
  const controls = page.locator(
    'button,a,[role="menuitem"],[role="menuitemradio"]',
  );
  const issues: {
    kind: string;
    text: string;
    actual: number;
    expected: number;
  }[] = [];
  for (let index = 0; index < (await controls.count()); index++) {
    const control = controls.nth(index);
    const point = await control.evaluate((element) => {
      if (
        !element.checkVisibility({
          visibilityProperty: true,
          opacityProperty: true,
        }) ||
        element.closest('[inert],.sr-only')
      )
        return null;
      const box = element.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) return null;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      return element.contains(document.elementFromPoint(x, y))
        ? { x, y }
        : null;
    });
    if (point === null) continue;
    // Scrolling a touch target into view can pan a phone sheet horizontally.
    await page.mouse.move(point.x, point.y);
    const stateContrast = await control.evaluate(async (element) => {
      if (
        !element.matches(
          '[data-ui-row],[role=menuitem],[role=menuitemradio],[role=option]',
        )
      )
        return null;
      const surface = element.parentElement?.closest(
        '.bg-overlay,.bg-card-raised,.coarse\\:bg-card-raised',
      );
      if (!surface) return null;
      // A responsive raised card is a flat, transparent group on desktop.
      if (
        ['transparent', 'rgba(0, 0, 0, 0)'].includes(
          getComputedStyle(surface).backgroundColor,
        )
      )
        return null;
      await new Promise((resolve) => setTimeout(resolve, 150));
      const colour = (value: string) => {
        const probe = document.createElement('span');
        probe.style.backgroundColor = value;
        element.append(probe);
        const result = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return result;
      };
      const luminance = (value: string) => {
        const channels =
          value
            .match(/[\d.]+/g)
            ?.slice(0, 3)
            .map(Number) ?? [];
        return channels.reduce((sum, c, i) => {
          const v = c / 255;
          return (
            sum +
            (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) *
              ([0.2126, 0.7152, 0.0722][i] ?? 0)
          );
        }, 0);
      };
      const base = luminance(getComputedStyle(surface).backgroundColor);
      const fills = [
        getComputedStyle(element).backgroundColor,
        colour('var(--notes-surface-active)'),
      ];
      return Math.min(
        ...fills.map((fill) => {
          const v = luminance(fill);
          return (Math.max(v, base) + 0.05) / (Math.min(v, base) + 0.05);
        }),
      );
    });
    if (stateContrast !== null && stateContrast < 1.2)
      issues.push({
        kind: 'surface state contrast',
        text: await control.evaluate((e) => e.textContent ?? ''),
        actual: stateContrast,
        expected: 1.2,
      });
    const measured = await control.evaluate((element) => {
      const visible = (item: Element) =>
        item.checkVisibility({
          visibilityProperty: true,
          opacityProperty: true,
        }) && !item.closest('.invisible,.sr-only');
      const painted = (item: Element) =>
        !['transparent', 'rgba(0, 0, 0, 0)'].includes(
          getComputedStyle(item).backgroundColor,
        );
      const surface = painted(element)
        ? element
        : [...element.children].find(
            (child) => visible(child) && painted(child),
          );
      if (!surface) return null;
      const box = surface.getBoundingClientRect(),
        style = getComputedStyle(surface),
        before = getComputedStyle(surface, '::before');
      const boxes: { left: number; right: number }[] = [];
      for (const child of surface.childNodes) {
        if (child instanceof Element && visible(child)) {
          if (getComputedStyle(child).display === 'contents') {
            for (const nested of child.children)
              if (visible(nested)) boxes.push(nested.getBoundingClientRect());
          } else boxes.push(child.getBoundingClientRect());
        } else if (
          child.nodeType === Node.TEXT_NODE &&
          child.textContent?.trim()
        ) {
          const range = document.createRange();
          range.selectNodeContents(child);
          boxes.push(range.getBoundingClientRect());
        }
      }
      if (!boxes.length) return null;
      const extension =
        surface.classList.contains('ui-content-row') ||
        (surface.classList.contains('ui-setting-fill') &&
          matchMedia('(pointer:fine)').matches)
          ? Math.abs(parseFloat(before.left))
          : 0;
      return {
        row: element.matches(
          '[data-ui-row],.ui-list-row,[role^="menuitem"],[role="option"]',
        ),
        text: element.getAttribute('aria-label') ?? element.textContent ?? '',
        left:
          Math.min(...boxes.map((part) => part.left)) - box.left + extension,
        right:
          box.right - Math.max(...boxes.map((part) => part.right)) + extension,
        padding: parseFloat(style.paddingLeft) + extension,
        border: parseFloat(style.borderLeftWidth),
        rightPadding: parseFloat(style.paddingRight) + extension,
      };
    });
    if (measured) {
      const { text, left, right, padding, rightPadding, border, row } =
        measured;
      if (
        left <= 0 ||
        right <= 0 ||
        (!row && Math.abs(left - right) > 1) ||
        Math.abs(padding - rightPadding) > 1 ||
        left < padding + border - 1 ||
        right < rightPadding + border - 1
      )
        issues.push({
          kind: 'hover fill padding',
          text: text.trim().slice(0, 80),
          actual: Math.min(left, right),
          expected: Math.max(padding + border, 1),
        });
    }
  }
  await page.mouse.move(0, 0);
  return issues;
}
