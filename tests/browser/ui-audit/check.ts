export type Rule =
  | 'C1 overlap'
  | 'C1 rule clearance'
  | 'C1 clipped text'
  | 'C1 page overflow'
  | 'C2 group spacing'
  | 'C3 dialog inset'
  | 'C4 control height'
  | 'C7 scrim'
  | 'C8 column alignment'
  | 'C9 type role'
  | 'C10 touch target'
  | 'C10 keyboard focus';

export type Finding = {
  rule: Rule;
  subject: string;
  measurement: string;
};

export type Alignment = {
  scope: string;
  reference: string;
  targets: string;
  edge: 'left' | 'right';
  text?: string;
};

export const typeRoles = [
  'title-page',
  'title-header',
  'body',
  'label',
  'value',
  'secondary',
  'group',
  'small',
  'avatar',
  'preview-body',
  'preview-first',
  'preview-heading',
  'code',
] as const;

export type CheckOptions = {
  roles: readonly string[];
  alignment?: readonly Alignment[];
  keyboard?: boolean;
};

export type Report = ReturnType<typeof checkLayout>;

// Playwright serializes this function. The body runs in the measured document.
export function checkLayout(options: CheckOptions) {
  const findings: Finding[] = [];
  const type: Record<string, string[]> = {};
  const { innerWidth: width, innerHeight: height } = window;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const touch = coarse ? (width < 768 ? 44 : 40) : 0;
  const dialog = 'dialog, [role="dialog"], [role="alertdialog"]';
  const layers = `${dialog}, [role="menu"], [role="listbox"], [popover], [data-popover]`;
  const controlsSelector = [
    'button',
    'a[href]',
    'input:not([type="hidden"])',
    'select',
    'textarea',
    'summary',
    '[role="button"]',
    '[role="menuitem"]',
    '[role="menuitemradio"]',
    '[role="menuitemcheckbox"]',
    '[role="option"]',
    '[role="tab"]',
    '[role="switch"]',
    '[role="checkbox"]',
    '[role="radio"]',
  ].join(',');
  const tolerance = 1;
  const missingPaint =
    /^(?:transparent|rgba\([^)]*,\s*0\)|.*\/\s*0(?:%|\.0+)?\))$/;
  const round = (value: number) => Math.round(value * 10) / 10;
  const layer = (element: Element) => element.closest(layers) ?? document.body;
  const bounds = (element: Element) => element.getBoundingClientRect();
  const overlap = (
    start: number,
    end: number,
    otherStart: number,
    otherEnd: number,
  ) => Math.min(end, otherEnd) - Math.max(start, otherStart);
  const clipped = (value: string) =>
    /^(hidden|clip|auto|scroll|overlay)$/.test(value);
  const outside = (rect: DOMRect, container: DOMRect, axis: 'x' | 'y') =>
    axis === 'x'
      ? overlap(rect.left, rect.right, container.left, container.right) <= 0
      : overlap(rect.top, rect.bottom, container.top, container.bottom) <= 0;

  function visible(element: Element, rect = bounds(element)) {
    if (
      rect.width < 1 ||
      rect.height < 1 ||
      rect.bottom <= 0 ||
      rect.right <= 0 ||
      rect.top >= height ||
      rect.left >= width ||
      !element.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true,
      })
    )
      return false;
    for (let node: Element | null = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.clipPath !== 'none' || style.clip !== 'auto') return false;
      if (
        node !== element &&
        ((clipped(style.overflowX) && outside(rect, bounds(node), 'x')) ||
          (clipped(style.overflowY) && outside(rect, bounds(node), 'y')))
      )
        return false;
      if (style.position === 'fixed') break;
    }
    return true;
  }

  const dialogs = [...document.querySelectorAll(dialog)].filter((element) =>
    visible(element),
  );
  const topDialog = dialogs.at(-1);
  const modal = dialogs
    .filter((panel) => panel.matches(':modal, [aria-modal="true"]'))
    .at(-1);

  function inActiveLayer(element: Element) {
    return (
      !element.closest('[inert], [data-sheet-drag]') &&
      (!modal ||
        modal.contains(element) ||
        !element.closest('#root, [data-notes-dialog-root]'))
    );
  }

  function label(element: Element) {
    const labelledBy = element
      .getAttribute('aria-labelledby')
      ?.split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
    return (
      element.getAttribute('aria-label') ||
      labelledBy ||
      (element instanceof HTMLElement
        ? element.innerText
        : element.textContent) ||
      element.getAttribute('placeholder') ||
      element.getAttribute('title') ||
      element.tagName.toLowerCase()
    )
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 85);
  }

  function add(rule: Rule, subject: string, measurement: string) {
    findings.push({ rule, subject, measurement });
  }

  function hit(element: Element, rect = bounds(element)) {
    const x = Math.max(rect.left, 0);
    const y = Math.max(rect.top, 0);
    const right = Math.min(rect.right, width);
    const bottom = Math.min(rect.bottom, height);
    return [0.25, 0.5, 0.75].some((point) => {
      const receiver = document.elementFromPoint(
        x + (right - x) * point,
        y + (bottom - y) * point,
      );
      return receiver !== null && element.contains(receiver);
    });
  }

  const elements = [...document.querySelectorAll('body *')].filter(
    (element) => visible(element) && inActiveLayer(element),
  );
  const controls = elements.filter((element) =>
    element.matches(controlsSelector),
  );
  const targets = controls.filter((element) => hit(element));

  for (const [index, a] of targets.entries()) {
    if (a.matches(':disabled')) continue;
    const ra = bounds(a);
    for (const b of targets.slice(index + 1)) {
      if (
        layer(a) !== layer(b) ||
        a.contains(b) ||
        b.contains(a) ||
        b.matches(':disabled')
      )
        continue;
      const rb = bounds(b);
      const x = overlap(ra.left, ra.right, rb.left, rb.right);
      const y = overlap(ra.top, ra.bottom, rb.top, rb.bottom);
      if (x > tolerance && y > tolerance)
        add(
          'C1 overlap',
          [label(a), label(b)].sort().join(' / '),
          `${round(x)} x ${round(y)} px`,
        );
    }
  }

  const rules: {
    owner: Element;
    left: number;
    right: number;
    y: number;
    edge: string;
  }[] = [];
  for (const owner of elements) {
    const box = bounds(owner);
    if (box.width < 40 || owner.matches(controlsSelector)) continue;
    const css = getComputedStyle(owner);
    for (const pseudo of ['', '::before', '::after']) {
      const style = pseudo ? getComputedStyle(owner, pseudo) : css;
      if (
        pseudo &&
        (style.content === 'none' ||
          style.display === 'none' ||
          Number(style.opacity) === 0 ||
          style.position !== 'absolute')
      )
        continue;
      const top = parseFloat(style.top);
      const bottom = parseFloat(style.bottom);
      const left = parseFloat(style.left);
      const right = parseFloat(style.right);
      const outerHeight = parseFloat(style.height);
      if (
        pseudo &&
        (!Number.isFinite(outerHeight) ||
          !Number.isFinite(left) ||
          (!Number.isFinite(top) && !Number.isFinite(bottom)))
      )
        continue;
      const ruleTop = pseudo
        ? Number.isFinite(top)
          ? box.top + top
          : box.bottom - bottom - outerHeight
        : box.top;
      const ruleBottom = pseudo ? ruleTop + outerHeight : box.bottom;
      const ruleLeft = pseudo ? box.left + left : box.left;
      const ruleRight = pseudo
        ? Number.isFinite(right)
          ? box.right - right
          : ruleLeft + parseFloat(style.width)
        : box.right;
      for (const edge of ['top', 'bottom'] as const) {
        const border =
          edge === 'top' ? style.borderTopWidth : style.borderBottomWidth;
        const color =
          edge === 'top' ? style.borderTopColor : style.borderBottomColor;
        const line = parseFloat(border);
        if (!line || missingPaint.test(color)) continue;
        rules.push({
          owner,
          left: ruleLeft,
          right: ruleRight,
          y: edge === 'top' ? ruleTop + line / 2 : ruleBottom - line / 2,
          edge: `${pseudo}${edge}`,
        });
      }
      if (
        (pseudo ? outerHeight : box.height) <= 2 &&
        (owner.matches('hr') || !missingPaint.test(style.backgroundColor))
      )
        rules.push({
          owner,
          left: ruleLeft,
          right: ruleRight,
          y: (ruleTop + ruleBottom) / 2,
          edge: pseudo || 'fill',
        });
    }
  }
  for (const control of targets) {
    const rect = bounds(control);
    for (const rule of rules) {
      if (
        layer(rule.owner) !== layer(control) ||
        control.contains(rule.owner) ||
        rule.right - rule.left < rect.width * 1.5 ||
        overlap(rule.left, rule.right, rect.left, rect.right) < 4
      )
        continue;
      const gap = Math.max(rect.top - rule.y, rule.y - rect.bottom);
      if (gap >= 3) continue;
      // A sticky header can hide a divider in the scroll region below it.
      const above = document.elementFromPoint(
        Math.max(
          0,
          Math.min(
            width - 1,
            (Math.max(rule.left, rect.left) +
              Math.min(rule.right, rect.right)) /
              2,
          ),
        ),
        rule.y,
      );
      if (
        above &&
        !control.contains(above) &&
        (gap <= 0 ||
          (!rule.owner.contains(above) && !above.contains(rule.owner)))
      )
        continue;
      add(
        'C1 rule clearance',
        `${label(control)} / ${rule.edge}`,
        `${round(gap)} px gap`,
      );
    }
  }
  if (document.documentElement.scrollWidth > width + tolerance)
    add(
      'C1 page overflow',
      'document',
      `${document.documentElement.scrollWidth - width} px`,
    );

  const layoutRow =
    '[data-ui-row], [data-menu-row], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"]';
  const controlRegion = `${layers}, form, main, header, footer, nav, aside, [role="toolbar"], [data-settings-scroll]`;
  const controlGroups = new Map<Element, Map<string, Element[]>>();
  for (const control of targets) {
    const css = getComputedStyle(control);
    const row = control.matches(layoutRow);
    const action =
      control.matches('button') &&
      !!control.textContent?.trim() &&
      parseFloat(css.borderTopWidth) > 0;
    if (!row && !action) continue;
    const region =
      (row ? control.parentElement : control.closest(dialog)) ??
      control.parentElement?.closest(controlRegion) ??
      document.body;
    const role = row
      ? `row ${control.getAttribute('data-ui-row') ?? ''}`.trim()
      : 'bordered action';
    const parent = row ? (control.parentElement ?? region) : region;
    const groups = controlGroups.get(parent) ?? new Map<string, Element[]>();
    controlGroups.set(parent, groups);
    const items = groups.get(role) ?? [];
    groups.set(role, items);
    items.push(control);
  }
  for (const groups of controlGroups.values()) {
    for (const [role, items] of groups) {
      const heights = items.map((item) => Math.round(bounds(item).height));
      if (Math.max(...heights) - Math.min(...heights) <= tolerance) continue;
      const distinct = [...new Set(heights)].sort((a, b) => a - b);
      add(
        'C4 control height',
        `${role}: ${items.map(label).sort().join(' / ')}`,
        distinct.join(' / '),
      );
    }
  }

  for (const panel of dialogs) {
    if (panel !== topDialog) continue;
    const box = bounds(panel);
    const fullWidth = box.width >= width - tolerance;
    const fullHeight = box.height >= height - tolerance;
    const css = getComputedStyle(panel);
    const hasPadding = [
      css.paddingTop,
      css.paddingRight,
      css.paddingBottom,
      css.paddingLeft,
    ].some((padding) => parseFloat(padding) > 0);
    if (!fullWidth && (panel.matches('[data-dialog-inset]') || hasPadding)) {
      const children = [
        ...panel.querySelectorAll(
          'button, input, textarea, select, svg, h1, h2, h3, p, span',
        ),
      ].filter(
        (child) =>
          visible(child) &&
          !child.closest('[aria-hidden="true"], [data-sheet-drag]') &&
          !['absolute', 'fixed'].includes(getComputedStyle(child).position) &&
          hit(child),
      );
      if (
        children.length &&
        panel.scrollHeight <= panel.clientHeight + tolerance
      ) {
        const boxes = children.map(bounds);
        const pad = [
          Math.min(...boxes.map((child) => child.top)) - box.top,
          box.right - Math.max(...boxes.map((child) => child.right)),
          box.bottom - Math.max(...boxes.map((child) => child.bottom)),
          Math.min(...boxes.map((child) => child.left)) - box.left,
        ].map(round);
        if (
          Math.min(...pad) >= 0 &&
          Math.max(...pad) - Math.min(...pad) > tolerance
        )
          add('C3 dialog inset', label(panel), pad.join(' / '));
      }
    }
    if (fullWidth && panel.matches('.phone-sheet') && !fullHeight) {
      for (const body of panel.querySelectorAll('[data-form-column]')) {
        if (!visible(body)) continue;
        const content = bounds(body);
        const left = content.left - box.left;
        const right = box.right - content.right;
        if (Math.abs(left - right) > tolerance)
          add(
            'C3 dialog inset',
            label(panel),
            `${round(left)} / ${round(right)} px horizontal`,
          );
      }
    }
    if (
      panel.matches(':modal, [aria-modal="true"]') &&
      !(fullWidth && fullHeight)
    ) {
      const root =
        panel.closest('[data-notes-dialog-root]') ?? panel.parentElement;
      const candidates = root
        ? [root, ...root.querySelectorAll('[data-sheet-scrim], [data-scrim]')]
        : [];
      const scrim = candidates.some((candidate) => {
        const rect = bounds(candidate);
        const style = getComputedStyle(candidate);
        return (
          rect.width >= width - tolerance &&
          rect.height >= height - tolerance &&
          candidate.checkVisibility({
            opacityProperty: true,
            visibilityProperty: true,
          }) &&
          !missingPaint.test(style.backgroundColor) &&
          (candidate.contains(panel) ||
            !candidate.contains(
              document.elementFromPoint(
                box.left + box.width / 2,
                box.top + box.height / 2,
              ),
            ))
        );
      });
      const backdrop =
        panel.matches(':modal') &&
        !missingPaint.test(
          getComputedStyle(panel, '::backdrop').backgroundColor,
        );
      if (!scrim && !backdrop)
        add('C7 scrim', label(panel), 'No viewport scrim behind the modal');
    }
  }

  for (const container of elements.filter((element) =>
    element.matches('[data-form-column]'),
  )) {
    const groups = [...container.children].filter(
      (child) => visible(child) && child.matches('section, [role="group"]'),
    );
    if (groups.length < 2) continue;
    for (const [index, group] of groups.entries()) {
      const next = groups[index + 1];
      if (!next) continue;
      const gap = bounds(next).top - bounds(group).bottom;
      const inside = parseFloat(getComputedStyle(group).rowGap);
      if (Number.isFinite(inside) && gap < inside + tolerance)
        add(
          'C2 group spacing',
          label(group),
          `${round(gap)} px between groups, ${inside} px within group`,
        );
    }
  }
  for (const {
    scope,
    reference,
    targets: selector,
    edge,
    text,
  } of options.alignment ?? []) {
    for (const parent of document.querySelectorAll(scope)) {
      if (!visible(parent) || !inActiveLayer(parent)) continue;
      const anchor = parent.querySelector(reference);
      if (!anchor || !visible(anchor)) continue;
      for (const target of parent.querySelectorAll(selector)) {
        if (!visible(target) || target === anchor || !inActiveLayer(target))
          continue;
        if (text !== undefined && target.textContent?.trim() !== text) continue;
        const offset = bounds(target)[edge] - bounds(anchor)[edge];
        if (Math.abs(offset) > tolerance)
          add(
            'C8 column alignment',
            `${label(target)} / ${edge}`,
            `${round(offset)} px`,
          );
      }
    }
  }

  const roleStyles = new Map<string, string>();
  const rootStyle = getComputedStyle(document.documentElement);
  const rootSize = parseFloat(rootStyle.fontSize);
  const probe = document.createElement('span');
  probe.style.cssText = 'position: fixed; visibility: hidden; contain: layout';
  document.body.append(probe);
  for (const role of options.roles) {
    probe.className = 'text-' + role;
    const token = rootStyle.getPropertyValue(`--text-${role}`).trim();
    const weight = rootStyle
      .getPropertyValue(`--text-${role}--font-weight`)
      .trim();
    const style = getComputedStyle(probe);
    if (token && weight && /^[\d.]+(px|rem)$/.test(token)) {
      const size = parseFloat(token) * (token.endsWith('rem') ? rootSize : 1);
      roleStyles.set(role, `${round(size)}/${weight}`);
    } else if (
      style.fontSize !== rootStyle.fontSize ||
      style.fontWeight !== rootStyle.fontWeight
    ) {
      roleStyles.set(
        role,
        `${round(parseFloat(style.fontSize))}/${style.fontWeight}`,
      );
    }
  }
  probe.remove();
  if (!roleStyles.size) throw new Error('No design type tokens found.');
  const note =
    'article.text-note, .cm-content, .cm-tooltip-autocomplete, .note-content, [data-note-content]';
  function inspectType(
    element: Element,
    value: string,
    rect: DOMRect,
    style: CSSStyleDeclaration,
  ) {
    if (
      element.closest(note) ||
      !visible(element, rect) ||
      !inActiveLayer(element)
    )
      return;
    const sample = value.replace(/\s+/g, ' ').trim().slice(0, 45);
    if (!sample) return;
    const size = parseFloat(style.fontSize);
    const pair = `${round(size)}/${style.fontWeight}`;
    const combination = `${pair}/${style.lineHeight}`;
    const samples = (type[combination] ??= []);
    if (samples.length < 4 && !samples.includes(sample)) samples.push(sample);
    const declared =
      element.getAttribute('data-type-role') ??
      options.roles.find((role) => element.classList.contains('text-' + role));
    if (
      declared
        ? roleStyles.get(declared) !== pair
        : ![...roleStyles.values()].includes(pair)
    )
      add(
        'C9 type role',
        `${declared ?? 'Unclassified'} / ${pair} / ${sample}`,
        combination,
      );
  }

  const walker = document.createTreeWalker(
    modal ?? document.body,
    NodeFilter.SHOW_TEXT,
  );
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    const value = node.textContent?.trim();
    if (!element || !value || element.closest('script, style, title, svg'))
      continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    const style = getComputedStyle(element);
    inspectType(element, value, rect, style);
    if (
      !(element instanceof HTMLElement) ||
      !visible(element, rect) ||
      !inActiveLayer(element) ||
      element.closest(note) ||
      style.textOverflow === 'ellipsis' ||
      style.webkitLineClamp !== 'none'
    )
      continue;
    const box = bounds(element);
    const x =
      /^(hidden|clip)$/.test(style.overflowX) &&
      rect.width > box.width + tolerance;
    const y =
      /^(hidden|clip)$/.test(style.overflowY) &&
      rect.height > box.height + tolerance;
    if (x || y)
      add('C1 clipped text', label(element), x ? 'horizontal' : 'vertical');
  }
  for (const field of controls) {
    if (
      field instanceof HTMLInputElement &&
      /^(radio|checkbox|range|color|file)$/.test(field.type)
    )
      continue;
    if (
      field instanceof HTMLInputElement ||
      field instanceof HTMLTextAreaElement ||
      field instanceof HTMLSelectElement
    ) {
      const placeholder =
        field instanceof HTMLSelectElement ? '' : field.placeholder;
      const value =
        field instanceof HTMLSelectElement
          ? field.selectedOptions[0]?.textContent
          : field.value;
      if (value || placeholder)
        inspectType(
          field,
          value || placeholder,
          bounds(field),
          getComputedStyle(field, value ? null : '::placeholder'),
        );
    }
  }

  if (touch) {
    for (const control of targets) {
      if (
        control.matches(':disabled, [aria-disabled="true"]') ||
        control.closest(note)
      )
        continue;
      const target =
        control instanceof HTMLInputElement &&
        /^(checkbox|radio)$/.test(control.type)
          ? ([...(control.labels ?? [])].find((item) => visible(item)) ??
            control)
          : control;
      const rect = bounds(target);
      if (rect.width < touch - tolerance || rect.height < touch - tolerance)
        add(
          'C10 touch target',
          label(control),
          `${round(rect.width)} x ${round(rect.height)} px`,
        );
    }
  }

  const active = document.activeElement;
  if (
    options.keyboard &&
    active &&
    active.matches(controlsSelector) &&
    visible(active)
  ) {
    const styles = [
      active,
      ...[active.closest('label'), active.parentElement].filter(
        (element) => element !== null,
      ),
    ].flatMap((element) => [
      getComputedStyle(element),
      getComputedStyle(element, '::after'),
      getComputedStyle(element, '::before'),
    ]);
    const painted = styles.some(
      (style) =>
        (parseFloat(style.outlineWidth) > 0 &&
          style.outlineStyle !== 'none' &&
          !missingPaint.test(style.outlineColor)) ||
        (style.boxShadow !== 'none' && style.boxShadow !== ''),
    );
    if (!painted)
      add(
        'C10 keyboard focus',
        label(active),
        'No visible focus outline or ring',
      );
  }

  return { width, height, coarse, type, findings };
}
