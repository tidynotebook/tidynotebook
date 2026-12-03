export type Rule =
  | 'C1 overlap'
  | 'C1 ellipsis'
  | 'C1 curved divider'
  | 'C1 editor toolbar row'
  | 'C1 toolbar overflow'
  | 'C2 mark spacing'
  | 'C3 duplicate dismiss'
  | 'C3 sheet footer'
  | 'C3 picker footer'
  | 'C4 key cap'
  | 'C4 section action'
  | 'C5 duplicate icon'
  | 'C5 avatar style'
  | 'C6 footer structure'
  | 'C7 segment track'
  | 'C8 overlay edge'
  | 'C8 indicator edge'
  | 'C8 icon column'
  | 'C10 pointer focus'
  | 'C10 choice role'
  | 'C1 rule clearance'
  | 'C1 clipped text'
  | 'C1 page overflow'
  | 'C2 group spacing'
  | 'C3 shared footer'
  | 'C3 dialog inset'
  | 'C4 control height'
  | 'C7 scrim'
  | 'C8 column alignment'
  | 'C8 assignee choices'
  | 'C9 type role'
  | 'C9 task title spacing'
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
  minWidth?: number;
  text?: string;
  targetInk?: boolean;
};

export type CheckOptions = {
  roles: Readonly<
    Record<string, { size: number; line: number; weight: number }>
  >;
  alignment?: readonly Alignment[];
  state?: string;
  pointerMenu?: boolean;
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

  function clipToScrollport(
    rect: DOMRect,
    element: Element,
    style: CSSStyleDeclaration,
  ) {
    const box = bounds(element);
    const scrollX =
      /^(auto|scroll)$/.test(style.overflowX) &&
      element.scrollWidth > element.clientWidth + tolerance;
    const scrollY =
      /^(auto|scroll)$/.test(style.overflowY) &&
      element.scrollHeight > element.clientHeight + tolerance;
    const left = scrollX
      ? Math.max(rect.left, box.left + element.clientLeft)
      : rect.left;
    const right = scrollX
      ? Math.min(
          rect.right,
          box.left + element.clientLeft + element.clientWidth,
        )
      : rect.right;
    const top = scrollY
      ? Math.max(rect.top, box.top + element.clientTop)
      : rect.top;
    const bottom = scrollY
      ? Math.min(
          rect.bottom,
          box.top + element.clientTop + element.clientHeight,
        )
      : rect.bottom;
    return new DOMRect(
      left,
      top,
      Math.max(0, right - left),
      Math.max(0, bottom - top),
    );
  }

  function scrollportPaint(element: Element, rect: DOMRect) {
    for (let node = element.parentElement; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      rect = clipToScrollport(rect, node, style);
      if (style.position === 'fixed') break;
    }
    return rect;
  }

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

  const scrimSelector = '[data-sheet-scrim], [data-drawer-scrim], [data-scrim]';
  // Painted glyph slots, hairlines, and input highlights remain visible.
  const hidden =
    '[inert], [aria-hidden="true"]:not(svg, span, [data-scroll-edge], [data-task-title-mirror], :has(> mark)), [data-sheet-drag]';
  const renderedDialogs = [...document.querySelectorAll(dialog)].filter(
    (panel) => visible(panel) && !panel.closest(hidden),
  );
  const modals = renderedDialogs.filter(
    (panel) =>
      panel.matches(':modal, [aria-modal="true"]') ||
      [...(panel.parentElement?.children ?? [])].some(
        (item) =>
          item.matches(scrimSelector) &&
          visible(item) &&
          !missingPaint.test(getComputedStyle(item).backgroundColor),
      ),
  );
  const modal =
    modals.findLast((panel) => panel.matches(':modal')) ?? modals.at(-1);
  const ownedLayers = modal ? [modal] : [];
  for (const scope of ownedLayers) {
    for (const trigger of scope.querySelectorAll(
      '[aria-owns], [aria-expanded="true"][aria-controls]',
    )) {
      if (trigger.closest(hidden)) continue;
      const ids = [
        trigger.getAttribute('aria-owns'),
        trigger.getAttribute('aria-controls'),
      ]
        .filter(Boolean)
        .join(' ')
        .split(/\s+/);
      for (const id of ids) {
        const target = document.getElementById(id);
        if (
          target?.matches(
            '[role="menu"], [role="listbox"], [popover], [data-popover]',
          ) &&
          !ownedLayers.includes(target)
        )
          ownedLayers.push(target);
      }
    }
  }

  function inActiveLayer(element: Element) {
    return (
      !element.closest(hidden) &&
      (!modal || ownedLayers.some((scope) => scope.contains(element))) &&
      (!modal ||
        !modals.some(
          (panel) =>
            panel !== modal && modal.contains(panel) && panel.contains(element),
        ))
    );
  }
  const active = (item: Element) => inActiveLayer(item) && visible(item);
  const shown = (root: ParentNode, selector: string) =>
    [...root.querySelectorAll(selector)].filter(active);
  const dialogs = renderedDialogs.filter(active);
  const topDialog = modal ?? dialogs.at(-1);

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

  const elements = shown(document, 'body *');
  const controls = elements.filter((element) =>
    element.matches(controlsSelector),
  );
  const targets = controls.filter((element) => hit(element));
  const hittable = new Set(targets);
  const painted = controls.map((control) =>
    scrollportPaint(control, bounds(control)),
  );

  for (const [index, a] of controls.entries()) {
    if (a.matches(':disabled')) continue;
    const ra = painted[index];
    if (!ra) continue;
    for (let next = index + 1; next < controls.length; next++) {
      const b = controls[next];
      const rb = painted[next];
      if (
        !b ||
        !rb ||
        layer(a) !== layer(b) ||
        a.contains(b) ||
        b.contains(a) ||
        b.matches(':disabled')
      )
        continue;
      const x = overlap(ra.left, ra.right, rb.left, rb.right);
      const y = overlap(ra.top, ra.bottom, rb.top, rb.bottom);
      if (x <= tolerance || y <= tolerance) continue;
      if (!hittable.has(a) || !hittable.has(b)) {
        const at = document.elementsFromPoint(
          Math.max(0, Math.min(width - 1, Math.max(ra.left, rb.left) + x / 2)),
          Math.max(0, Math.min(height - 1, Math.max(ra.top, rb.top) + y / 2)),
        );
        const first = at[0];
        if (
          !first ||
          (!a.contains(first) && !b.contains(first)) ||
          !at.some((item) => a.contains(item)) ||
          !at.some((item) => b.contains(item))
        )
          continue;
      }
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
    if (box.width < 4 || owner.matches(controlsSelector)) continue;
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
        if (
          !line ||
          missingPaint.test(color) ||
          (parseFloat(style.borderLeftWidth) &&
            parseFloat(style.borderRightWidth))
        )
          continue;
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
      if (gap >= 4) continue;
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
  const pageOverflow = modal
    ? Math.max(-bounds(modal).left, bounds(modal).right - width)
    : document.documentElement.scrollWidth - width;
  if (pageOverflow > tolerance)
    add(
      'C1 page overflow',
      modal ? label(modal) : 'document',
      `${round(pageOverflow)} px`,
    );

  const layoutRow =
    '[data-ui-row], [data-menu-row], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"]';
  const controlRegion = `${layers}, form, main, header, footer, nav, aside, [role="toolbar"], [data-settings-scroll]`;
  const controlGroups = new Map<Element, Map<string, Element[]>>();
  for (const control of targets) {
    const css = getComputedStyle(control);
    const row = control.matches(layoutRow);
    const buttonRole = control.getAttribute('data-button-role');
    const calendar =
      control.matches('.ui-calendar-day') && control.closest('[role="grid"]');
    const action =
      control.matches('button') &&
      !!control.textContent?.trim() &&
      (parseFloat(css.borderTopWidth) > 0 ||
        !missingPaint.test(css.backgroundColor));
    if (!row && !action && !buttonRole) continue;
    const region =
      (row
        ? control.parentElement
        : control.closest(
            `${dialog}, [popover], [data-settings-scroll], .ui-dialog-footer, footer`,
          )) ??
      control.parentElement?.closest(controlRegion) ??
      document.body;
    const role = calendar
      ? 'calendar day'
      : row
        ? `row ${control.getAttribute('data-ui-row') ?? ''}`.trim()
        : (buttonRole ?? 'button action');
    const copy = row ? control.querySelector('.ui-settings-copy') : null;
    const controlBox = row
      ? control.querySelector('.ui-settings-control')
      : null;
    const contentHeight = Math.round(
      Math.max(
        copy ? bounds(copy).height : 0,
        controlBox ? bounds(controlBox).height : 0,
      ),
    );
    const category = contentHeight ? `${role}|${contentHeight}` : role;
    const parent =
      calendar || (row ? (control.parentElement ?? region) : region);
    const groups = controlGroups.get(parent) ?? new Map<string, Element[]>();
    controlGroups.set(parent, groups);
    const items = groups.get(category) ?? [];
    groups.set(category, items);
    items.push(control);
  }
  for (const groups of controlGroups.values()) {
    for (const [category, items] of groups) {
      const role = category.split('|')[0];
      const heights = items.map((item) => {
        const value = item.querySelector('[data-field-value]');
        return Math.round(
          bounds(item).height -
            (role === 'field' && value ? bounds(value).height : 0),
        );
      });
      if (Math.max(...heights) - Math.min(...heights) <= tolerance) continue;
      const distinct = [...new Set(heights)].sort((a, b) => a - b);
      add(
        'C4 control height',
        `${role}: ${items.map(label).sort().join(' / ')}`,
        distinct.join(' / '),
      );
    }
  }

  const actionBands = new Map<Element, Element[][]>();
  for (const item of targets) {
    if (
      !item.matches('button') ||
      item.matches(layoutRow) ||
      !item.textContent?.trim()
    )
      continue;
    const parent =
      item.closest('.ui-dialog-footer, footer, [role="group"], header') ??
      item.parentElement;
    if (!parent) continue;
    const bands = actionBands.get(parent) ?? [];
    const box = bounds(item);
    const band = bands.find((items) =>
      items.every((other) => {
        const peer = bounds(other);
        return (
          overlap(box.top, box.bottom, peer.top, peer.bottom) >
            Math.min(box.height, peer.height) / 2 &&
          overlap(box.left, box.right, peer.left, peer.right) <= tolerance
        );
      }),
    );
    if (band) band.push(item);
    else bands.push([item]);
    actionBands.set(parent, bands);
  }
  for (const bands of actionBands.values()) {
    for (const items of bands) {
      const hasUnpaintedAction = items.some((item) => {
        const style = getComputedStyle(item);
        return (
          !parseFloat(style.borderTopWidth) &&
          missingPaint.test(style.backgroundColor)
        );
      });
      if (!hasUnpaintedAction) continue;
      const heights = items.map((item) => round(bounds(item).height));
      if (Math.max(...heights) - Math.min(...heights) <= tolerance) continue;
      add(
        'C4 control height',
        `action row: ${items.map(label).join(' / ')}`,
        [...new Set(heights)].sort((a, b) => a - b).join(' / ') + ' px',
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
          'button, input, textarea, select, svg, h1, h2, h3, label, p, span, [data-ui-layout], [data-ui-row], [data-form-column], [data-dialog-footer], .ui-scroll-region',
        ),
      ].filter(
        (child) =>
          active(child) &&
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
        if (!active(body)) continue;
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
    if (panel === modal && !(fullWidth && fullHeight)) {
      const root =
        panel.closest('[data-notes-dialog-root]') ?? panel.parentElement;
      const candidates = root
        ? [root, ...root.querySelectorAll(scrimSelector)]
        : [];
      const scrim = candidates.some((candidate) => {
        const rect = bounds(candidate);
        const style = getComputedStyle(candidate);
        return (
          rect.left <= tolerance &&
          rect.top <= tolerance &&
          rect.right >= width - tolerance &&
          rect.bottom >= height - tolerance &&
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
      (child) => active(child) && child.matches('section, [role="group"]'),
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
    minWidth = 0,
    text,
    targetInk,
  } of options.alignment ?? []) {
    if (width < minWidth) continue;
    for (const parent of document.querySelectorAll(scope)) {
      if (!visible(parent) || !inActiveLayer(parent)) continue;
      const anchor = parent.querySelector(reference);
      if (!anchor || !active(anchor)) continue;
      for (const target of parent.querySelectorAll(selector)) {
        if (!visible(target) || target === anchor || !inActiveLayer(target))
          continue;
        if (text !== undefined && target.textContent?.trim() !== text) continue;
        const position = () => {
          if (!targetInk) return bounds(target)[edge];
          const range = document.createRange();
          range.selectNodeContents(target);
          return range.getBoundingClientRect()[edge];
        };
        const offset = position() - bounds(anchor)[edge];
        if (Math.abs(offset) > tolerance)
          add(
            'C8 column alignment',
            `${label(target)} / ${edge}`,
            `${round(offset)} px`,
          );
      }
    }
  }

  for (const column of shown(document, '[data-note-toolbar-column]')) {
    const toolbar = column.querySelector('[role="toolbar"]');
    if (toolbar && width < 768) {
      const style = getComputedStyle(toolbar);
      const buttons = Array.from(toolbar.querySelectorAll('button'));
      const boxes = buttons.map(bounds);
      const first = boxes[0];
      const issue = (measurement: string) =>
        add('C1 editor toolbar row', label(toolbar), measurement);
      if (!/^(auto|scroll)$/.test(style.overflowX))
        issue('Horizontal scrolling is unavailable');
      if (
        first &&
        boxes.some((box) => Math.abs(box.top - first.top) > tolerance)
      )
        issue('Tools wrap to another row');
      else if (
        boxes.slice(1).some((box, index) => {
          const previous = boxes[index];
          return (
            previous &&
            Math.abs(box.left - previous.right - parseFloat(style.columnGap)) >
              tolerance
          );
        })
      )
        issue('Gaps between tools differ');
      if (
        coarse &&
        boxes.some((box) => box.width < touch || box.height < touch)
      )
        issue('A tool has a touch target smaller than 44 px');
      if (
        buttons.some((button, index) => {
          const box = boxes[index];
          const icon = button.querySelector('svg');
          if (!box || !icon) return false;
          const glyph = bounds(icon);
          return (
            Math.abs(glyph.x + glyph.width / 2 - box.x - box.width / 2) >
              tolerance ||
            Math.abs(glyph.y + glyph.height / 2 - box.y - box.height / 2) >
              tolerance
          );
        })
      )
        issue('An icon is off center');
    }
    const line = column
      .closest('main')
      ?.querySelector('.cm-content > .cm-line');
    if (!line || !active(line)) continue;
    const excess = bounds(column).right - bounds(line).right;
    if (excess > tolerance)
      add(
        'C8 column alignment',
        'Editor toolbar / right',
        `${round(excess)} px past the text column`,
      );
  }

  const state = options.state ?? '';
  const button = 'button, [role="button"]';
  const row = '[data-ui-row], [data-menu-row], [role="option"]';
  const menu = '[role="menu"], [role="listbox"]';
  const heading = 'h1, h2, h3, [role="heading"]';
  const byLabel = (root: ParentNode, selector: string, text: string) =>
    shown(root, selector).find((item) => label(item) === text);
  const groupGap = (before: Element, after: Element) =>
    round(bounds(after).top - bounds(before).bottom);
  const paint = (element: Element) =>
    !missingPaint.test(getComputedStyle(element).backgroundColor);
  const hasBorder = (element: Element) =>
    parseFloat(getComputedStyle(element).borderTopWidth) > 0;
  const indent =
    '[data-indent], [data-ui-indent], [data-audit-indent], [role="treeitem"]';
  function alignEdge(
    item: Element,
    expected: number,
    edge: 'left' | 'right',
    group: string,
  ) {
    if (!active(item) || item.closest(indent)) return;
    const offset = round(bounds(item)[edge] - expected);
    if (Math.abs(offset) > tolerance)
      add(
        'C8 column alignment',
        `${group}: ${label(item)} / ${edge}`,
        `${offset} px`,
      );
  }
  for (const column of elements.filter((item) =>
    item.matches('.ui-page-column, [data-page-column]'),
  )) {
    const title = column.querySelector(
      '.ui-page-header h1, [data-page-header] h1',
    );
    if (!title) continue;
    const header = title.closest('.ui-page-header, [data-page-header]');
    if (!header) continue;
    const left = bounds(header).left;
    const buttonList = 'button, a[href], [role="button"]';
    const headerActions = shown(header, buttonList).filter(
      (item) => !/^Back\b/.test(label(item)),
    );
    if (!shown(header, buttonList).some((item) => /^Back\b/.test(label(item))))
      alignEdge(title, left, 'left', 'Page title');
    const right = headerActions.length
      ? Math.max(...headerActions.map((item) => bounds(item).right))
      : bounds(column).right;
    for (const item of shown(
      column,
      'section h2, section h3, [data-task-row], [data-page-row], li',
    )) {
      if (
        layer(item) !== layer(column) ||
        header?.contains(item) ||
        item.closest('article, nav, li li')
      )
        continue;
      const leading = item.matches('h2, h3')
        ? item
        : item.matches('[data-task-row]')
          ? (shown(item, controlsSelector)[0] ?? item)
          : ([...item.children].find(active) ?? item);
      alignEdge(leading, left, 'left', 'Page content');
    }
    for (const item of shown(
      column,
      'section h2 ~ button, section h3 ~ button, [data-page-trailing], [data-task-row] > button:last-child',
    )) {
      if (layer(item) !== layer(column) || item.matches('[data-task-list-row]'))
        continue;
      alignEdge(item, right, 'right', 'Page action');
    }
  }
  const visibleFooter = (panel: Element) =>
    [
      ...panel.querySelectorAll(
        '.ui-dialog-footer, [data-phone-sheet-footer], footer',
      ),
    ].filter((item) => inActiveLayer(item) && item.checkVisibility());
  const pickerFooter = (panel: Element) => {
    const names = ['Cancel', 'Clear', 'Done', 'Add reminder'];
    const action = [...panel.querySelectorAll(button)]
      .filter((item) => inActiveLayer(item) && item.checkVisibility())
      .filter(
        (item) =>
          !item.closest('[data-settings-inline-edit]') &&
          !item.hasAttribute('aria-haspopup') &&
          names.includes(label(item)),
      )
      .at(-1);
    return action?.parentElement ?? null;
  };

  for (const element of elements) {
    if (
      !element.matches(
        'kbd, [role="toolbar"], [data-task-row], hr, [role="separator"], [data-row-divider]',
      ) ||
      !hit(element) ||
      element.closest('article.text-note, .cm-content')
    )
      continue;
    if (element.matches('kbd')) {
      const line = parseFloat(
        getComputedStyle(element.parentElement ?? element).lineHeight,
      );
      const outer = bounds(element).height;
      if (Number.isFinite(line) && outer > line + tolerance)
        add(
          'C4 key cap',
          label(element),
          `${round(outer)} px outside ${line} px line`,
        );
    }
    if (
      element.matches('[role="toolbar"]') &&
      coarse &&
      !(width < 768 && element.closest('[data-note-toolbar-column]')) &&
      element.scrollWidth > element.clientWidth + tolerance
    )
      add(
        'C1 toolbar overflow',
        label(element),
        `${element.scrollWidth - element.clientWidth} px hidden`,
      );
    if (
      element.matches(
        '[data-task-row], hr, [role="separator"], [data-row-divider]',
      )
    ) {
      const css = getComputedStyle(element);
      if (parseFloat(css.borderLeftWidth) || parseFloat(css.borderRightWidth))
        continue;
      const bottom =
        parseFloat(css.borderBottomWidth) &&
        (parseFloat(css.borderBottomLeftRadius) ||
          parseFloat(css.borderBottomRightRadius));
      const top =
        parseFloat(css.borderTopWidth) &&
        (parseFloat(css.borderTopLeftRadius) ||
          parseFloat(css.borderTopRightRadius));
      if (bottom || top)
        add(
          'C1 curved divider',
          label(element),
          bottom ? 'bottom edge' : 'top edge',
        );
    }
  }

  const marks = elements.filter(
    (element) =>
      element.matches('mark') &&
      !element.closest('article.text-note, .cm-content'),
  );
  for (const [index, mark] of marks.entries()) {
    const css = getComputedStyle(mark);
    if (!parseFloat(css.paddingLeft) || !parseFloat(css.paddingRight))
      add('C2 mark spacing', 'Task match highlight', 'No horizontal padding');
    const next = marks[index + 1];
    if (
      next?.parentElement === mark.parentElement &&
      Math.abs(bounds(next).top - bounds(mark).top) <= tolerance
    ) {
      const gap = bounds(next).left - bounds(mark).right;
      if (gap < 1)
        add(
          'C2 mark spacing',
          'Adjacent task match highlights',
          `${round(gap)} px gap`,
        );
    }
  }

  if (topDialog) {
    const footer = visibleFooter(topDialog);
    const inferredFooter = pickerFooter(topDialog);
    const uncovered =
      inferredFooter && !footer.some((item) => item.contains(inferredFooter));
    if (uncovered) footer.push(inferredFooter);
    if (
      topDialog.closest('[data-notes-dialog-root]') &&
      (footer.some((item) => !item.hasAttribute('data-dialog-footer')) ||
        uncovered)
    )
      add(
        'C3 shared footer',
        label(topDialog),
        'Actions must use DialogFooter',
      );
    for (const area of footer) {
      if (coarse && topDialog.matches('.phone-sheet, [data-sheet]')) {
        const rect = bounds(area);
        let insideScroller = false;
        for (
          let parent = area.parentElement;
          parent && parent !== topDialog;
          parent = parent.parentElement
        ) {
          if (/^(auto|scroll)$/.test(getComputedStyle(parent).overflowY))
            insideScroller = true;
        }
        if (
          insideScroller ||
          rect.top < bounds(topDialog).top - tolerance ||
          rect.bottom > Math.min(height, bounds(topDialog).bottom) + tolerance
        )
          add(
            'C3 sheet footer',
            label(topDialog),
            'Actions extend beyond the visible sheet',
          );
      }
    }
    const closeGlyph = shown(topDialog, 'button[aria-label^="Close"]').some(
      (item) => !!item.querySelector('svg'),
    );
    const formFooter = footer.some(
      (area) =>
        area.hasAttribute('data-dialog-footer') &&
        shown(area, button).some((item) => label(item) !== 'Cancel'),
    );
    if (closeGlyph && !formFooter && byLabel(topDialog, button, 'Cancel'))
      add('C3 duplicate dismiss', label(topDialog), 'Close icon and Cancel');
  }

  function compareGaps(title: string, blocks: (Element | null | undefined)[]) {
    const held = blocks.filter(
      (item): item is Element =>
        item !== null && item !== undefined && active(item),
    );
    const gaps = held.slice(1).flatMap((item, index) => {
      const before = held[index];
      return before &&
        item.parentElement !== before &&
        !item.contains(before) &&
        !before.contains(item)
        ? [groupGap(before, item)]
        : [];
    });
    const scale = [0, 2, 4, 8, 12, 16, 24, 32, 48];
    if (
      gaps.length > 0 &&
      ((gaps.length > 1 && Math.max(...gaps) - Math.min(...gaps) > tolerance) ||
        gaps.some(
          (gap) =>
            gap < -tolerance ||
            !scale.some((step) => Math.abs(gap - step) <= tolerance),
        ))
    )
      add('C2 group spacing', title, gaps.join(' / ') + ' px');
  }

  const fields =
    '.ui-field-group, fieldset, [data-audit-group], [role="group"]';
  const layoutPanel = `${dialog}, [popover], [data-popover], .ui-settings-content section`;
  for (const panel of elements.filter((item) => item.matches(layoutPanel))) {
    const parents = [
      panel,
      ...shown(panel, 'form, [data-form-column], [data-ui-layout="stack"]'),
    ];
    for (const parent of parents) {
      if (parent !== panel && parent.closest(layoutPanel) !== panel) continue;
      const groups = [...parent.children].filter(
        (item) =>
          active(item) &&
          (item.matches(`${fields}, section`) ||
            (item.matches('[data-ui-layout="stack"]') &&
              !!item.querySelector(':scope > .ui-field-group'))),
      );
      if (groups.length) {
        const sameColumn = groups.every((group) => {
          const first = groups[0];
          if (!first) return false;
          return Math.abs(bounds(first).left - bounds(group).left) <= tolerance;
        });
        if (groups.length > 1 && sameColumn) compareGaps(label(panel), groups);
        const left =
          bounds(parent).left +
          parseFloat(getComputedStyle(parent).paddingLeft);
        for (const group of groups)
          alignEdge(group, left, 'left', 'Overlay content');
      }
      for (const group of groups.filter((item) =>
        item.matches('.ui-field-group'),
      )) {
        const title = shown(group, ':scope > label, :scope > legend')[0];
        if (!title) continue;
        const offset =
          bounds(title).top -
          bounds(group).top -
          parseFloat(getComputedStyle(group).paddingTop);
        if (offset > tolerance)
          add(
            'C2 group spacing',
            `Field start: ${label(title)}`,
            `${round(offset)} px`,
          );
        alignEdge(
          title,
          bounds(group).left + parseFloat(getComputedStyle(group).paddingLeft),
          'left',
          'Field label',
        );
      }
    }
    const title = panel.querySelector(heading);
    const body = panel.querySelector('[data-form-column]');
    if (body?.parentElement) {
      const region = body.parentElement;
      const css = getComputedStyle(region);
      alignEdge(
        body,
        bounds(region).left +
          parseFloat(css.borderLeftWidth) +
          parseFloat(css.paddingLeft),
        'left',
        'Overlay body',
      );
    }
    if (
      !title ||
      !body ||
      !active(title) ||
      !active(body) ||
      body.contains(title)
    )
      continue;
    let header = title;
    while (header.parentElement && header.parentElement !== panel)
      header = header.parentElement;
    if (header.contains(body)) continue;
    const expected = panel.matches('[data-dialog-inset]')
      ? 24
      : panel.matches('.phone-sheet, [data-sheet]')
        ? 16
        : 0;
    const gap = groupGap(header, body);
    if (Math.abs(gap - expected) > tolerance)
      add(
        'C2 group spacing',
        `Title to body: ${label(panel)}`,
        `${gap} px, expected ${expected} px`,
      );
  }

  for (const section of elements.filter((item) =>
    item.matches(
      '.ui-settings-content section[aria-label]:not(.ui-settings-action)',
    ),
  )) {
    const title = shown(section, heading)[0];
    if (!title) continue;
    let group = title;
    while (group.parentElement && group.parentElement !== section)
      group = group.parentElement;
    const body = group.nextElementSibling;
    if (!body || !active(body)) continue;
    const gap = groupGap(group, body);
    if (Math.abs(gap - 8) > tolerance)
      add(
        'C2 group spacing',
        `Title to body: ${label(section)}`,
        `${gap} px, expected 8 px`,
      );
  }
  if (topDialog && label(topDialog) === 'Deadline') {
    const presets = topDialog.querySelector('[aria-label="Quick dates"]');
    const calendar = topDialog.querySelector('[aria-label="Calendar"]');
    const phrases = topDialog.querySelector('input[id$="-phrase"]');
    const clock = topDialog.querySelector('input[id$="-time"]');
    const repeat = shown(topDialog, button).find((item) =>
      label(item).startsWith('Repeat'),
    );
    compareGaps('Deadline groups', [
      phrases?.closest('.ui-field-group'),
      presets,
      calendar,
      clock?.closest('[data-ui-layout="inline"]'),
      repeat,
    ]);
  }
  if (state === 'tasks-today-composer' || state === 'tasks-composer-typing') {
    const composer = document.querySelector('#task-line');
    const group = shown(
      document,
      'main [role="heading"], main h2, main h3',
    ).find((item) => label(item).startsWith('Overdue'));
    if (composer && group && active(composer)) {
      const pad = parseFloat(
        getComputedStyle(group.closest('main') ?? document.body).paddingTop,
      );
      const gap = groupGap(composer, group);
      if (gap + tolerance < pad)
        add(
          'C2 group spacing',
          'After task composer',
          `${gap} px compared with ${pad} px inset`,
        );
    }
  }
  const lists = document.querySelector('nav[aria-label="Task lists"]');
  if (lists && active(lists)) {
    const completed = shown(lists, 'a').find((item) =>
      label(item).startsWith('Completed'),
    );
    const upcoming = shown(lists, 'a').find((item) =>
      label(item).startsWith('Upcoming'),
    );
    const assigned = byLabel(lists, heading, 'Assigned');
    if (
      completed &&
      upcoming &&
      assigned &&
      groupGap(completed, assigned) <= groupGap(upcoming, completed) + tolerance
    )
      add(
        'C2 group spacing',
        'Assigned task lists',
        `${groupGap(completed, assigned)} px group gap`,
      );
  }

  const sectionActions = {
    'settings-notifications': 'Add channel',
    'settings-api-keys-apps': 'Create API key',
    'settings-members': 'Invite people',
  };
  for (const [topic, name] of Object.entries(sectionActions)) {
    if (state !== topic) continue;
    const action = byLabel(topDialog ?? document, button, name);
    if (!action) continue;
    const size = bounds(action).height;
    const recipe = hasBorder(action)
      ? 'bordered'
      : paint(action)
        ? 'filled'
        : 'text';
    const hasIcon = !!action.querySelector('svg');
    if (
      (!coarse &&
        (Math.abs(size - 28) > tolerance ||
          recipe !== 'bordered' ||
          !hasIcon)) ||
      (coarse && size < touch - tolerance)
    )
      add(
        'C4 section action',
        name,
        `${round(size)} px, ${recipe}, ${hasIcon ? 'icon' : 'no icon'}`,
      );
  }

  const overlayPanels = `${menu}, [popover]`;
  const anchoredPanels = new Set<Element>();
  const modalPanels = '.phone-sheet, [aria-modal="true"], :modal';
  const inlineOptions = (panel: Element) =>
    !panel.matches('[popover]') &&
    panel.matches(menu) &&
    (!!panel.parentElement?.closest(`${dialog}, [popover]`) ||
      panel.matches('#task-line [data-assignee-choices]')) &&
    !['absolute', 'fixed'].includes(getComputedStyle(panel).position);
  const overlayAlignment = (panel: Element, subject: string) => {
    const alignment = panel.getAttribute('data-overlay-align');
    if (alignment === 'start' || alignment === 'end') return alignment;
    add('C8 overlay edge', subject, 'Overlay does not use the shared recipe');
    return null;
  };
  for (const trigger of shown(document, '[aria-controls], [popovertarget]')) {
    const panel = document.getElementById(
      trigger.getAttribute('aria-controls') ??
        trigger.getAttribute('popovertarget') ??
        '',
    );
    if (
      !panel ||
      !panel.matches(`${overlayPanels}, dialog, [role="dialog"]`) ||
      !active(panel) ||
      panel.matches(modalPanels) ||
      inlineOptions(panel)
    )
      continue;
    anchoredPanels.add(panel);
    const alignment = overlayAlignment(panel, label(trigger));
    if (!alignment) continue;
    if (trigger.matches('.cm-content[aria-autocomplete="list"]')) continue;
    const column = trigger.closest('.ui-page-column');
    const anchor = bounds(trigger);
    const panelBox = bounds(panel);
    const fieldValue = trigger.querySelector('[data-field-value]');
    const start = fieldValue ? bounds(fieldValue).left : anchor.left;
    const left = Math.max(8, column ? bounds(column).left : 0);
    const right = Math.min(width - 8, column ? bounds(column).right : width);
    const wanted =
      alignment === 'start' ? start : anchor.right - panelBox.width;
    const expected = Math.max(left, Math.min(wanted, right - panelBox.width));
    const shift = panelBox.left - expected;
    if (Math.abs(shift) > tolerance || panelBox.right > right + tolerance)
      add(
        'C8 overlay edge',
        label(trigger),
        `${round(shift)} px from the anchored position`,
      );
  }

  for (const panel of shown(document, overlayPanels)) {
    if (anchoredPanels.has(panel) || inlineOptions(panel)) continue;
    overlayAlignment(panel, label(panel));
  }

  for (const panel of shown(document, '[role="dialog"][data-overlay-align]')) {
    const footer = panel.querySelector('[data-dialog-footer]');
    if (!footer) continue;
    const clip = bounds(panel);
    const actions = bounds(footer);
    let scrolls = false;
    for (
      let region = footer.parentElement;
      region;
      region = region.parentElement
    ) {
      if (/^(auto|scroll)$/.test(getComputedStyle(region).overflowY))
        scrolls = true;
      if (region === panel) break;
    }
    if (
      scrolls ||
      actions.top < clip.top - tolerance ||
      actions.bottom > Math.min(height, clip.bottom) + tolerance ||
      !visible(footer, actions)
    )
      add(
        'C3 picker footer',
        label(panel),
        'Actions must stay visible outside the scrolling body',
      );
  }

  for (const item of shown(
    document,
    '[role="menuitemradio"][aria-checked="true"], button[aria-pressed="true"]:has([data-menu-check])',
  )) {
    const check = item.querySelector('[data-menu-check]');
    if (!check || !active(check)) continue;
    const inset = bounds(item).right - bounds(check).right;
    const pad = parseFloat(getComputedStyle(item).paddingRight);
    if (Math.abs(inset - pad) > tolerance)
      add('C8 indicator edge', label(item), `${round(inset)} px from row end`);
  }

  if (topDialog && label(topDialog) === 'Assignee') {
    const items = shown(topDialog, '[data-menu-row], [data-ui-row="menu"]');
    const getLabel = (item: Element) =>
      item.querySelector('[data-menu-label], .ui-settings-copy');
    const first = items[0] && getLabel(items[0]);
    if (first)
      for (const item of items.slice(1)) {
        const text = getLabel(item);
        if (
          text &&
          Math.abs(bounds(text).left - bounds(first).left) > tolerance
        )
          add(
            'C8 icon column',
            label(item),
            `${round(bounds(text).left - bounds(first).left)} px label offset`,
          );
      }
  }

  if (state === 'tasks-composer-ambiguous') {
    const field = document.querySelector('#task-title');
    const choices = document.querySelector(
      '#task-line [data-assignee-choices]',
    );
    const rows = choices ? shown(choices, 'button') : [];
    if (!field || rows.length < 2)
      add('C8 assignee choices', 'Choose a member', 'Missing assignee rows');
    else
      for (const item of rows) {
        const avatar = item.querySelector('[data-presence-slot]');
        const text = item.querySelector('[data-menu-label]');
        if (
          !item.matches('[data-menu-row][role="menuitemradio"]') ||
          !avatar ||
          !text ||
          !avatar.classList.contains('rounded-full')
        )
          add(
            'C8 assignee choices',
            label(item),
            'Missing shared row or initial avatar',
          );
        else if (
          Math.abs(bounds(item).left - bounds(field).left) > tolerance ||
          Math.abs(
            bounds(avatar).left -
              bounds(item).left -
              parseFloat(getComputedStyle(item).paddingLeft),
          ) > tolerance ||
          !['left', 'start'].includes(getComputedStyle(text).textAlign)
        )
          add(
            'C8 assignee choices',
            label(text),
            'Choice does not start at the composer text edge',
          );
        const size = bounds(item).height;
        if (Math.abs(size - (coarse ? 44 : 28)) > tolerance)
          add('C4 control height', label(item), `${round(size)} px`);
      }
  }

  if (state === 'note-plan') {
    const rows = shown(document, '.cm-np-list-line');
    const bullet = rows.find((line) => line.querySelector('.cm-np-bullet'));
    const marker = bullet?.querySelector('.cm-np-bullet');
    const anchor = bullet?.querySelector('.cm-np-list-body');
    if (marker && anchor) {
      const glyph = document.createRange();
      glyph.selectNodeContents(marker);
      const gap = bounds(anchor).left - glyph.getBoundingClientRect().right;
      if (gap < 2 || gap > 8)
        add('C2 mark spacing', 'Markdown bullet text gap', `${round(gap)} px`);
    } else {
      add(
        'C2 mark spacing',
        'Markdown bullet text gap',
        'Missing bullet or text',
      );
    }
    if (anchor)
      for (const line of rows.filter((item) =>
        item.querySelector('.cm-np-task'),
      )) {
        const text = line.querySelector('.cm-np-list-body');
        if (
          text &&
          Math.abs(bounds(text).left - bounds(anchor).left) > tolerance
        )
          add(
            'C8 column alignment',
            'Markdown task text / left',
            `${round(bounds(text).left - bounds(anchor).left)} px`,
          );
      }
  }

  if (state === 'tasks-details-recurring') {
    for (const value of shown(
      document,
      'button[aria-label^="Repeat,"] .truncate, [data-wrap-value]',
    )) {
      const panel =
        value.closest(`${dialog}, aside`) ?? value.parentElement?.parentElement;
      const line = parseFloat(getComputedStyle(value).lineHeight);
      if (
        panel &&
        value.scrollWidth > value.clientWidth + tolerance &&
        bounds(panel).bottom - bounds(value).bottom >= line - tolerance
      )
        add(
          'C1 ellipsis',
          label(value),
          'Text could wrap in the remaining space',
        );
    }
  }

  if (options.pointerMenu) {
    const focused = document.activeElement?.closest(
      '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"]',
    );
    if (
      focused &&
      active(focused) &&
      focused.matches(':focus-visible') &&
      focused.closest(menu)
    )
      add(
        'C10 pointer focus',
        label(focused),
        'Focus-visible after pointer activation',
      );
  }

  if (state.startsWith('public-') && !modal) {
    const footer = [...document.querySelectorAll('footer')].find(inActiveLayer);
    if (footer) {
      const columns = [...footer.querySelectorAll('h2, h3')]
        .filter(inActiveLayer)
        .map(label);
      if (columns.join(' / ') !== 'Product / Resources / Open source')
        add('C6 footer structure', 'Public footer', columns.join(' / '));
    } else add('C6 footer structure', 'Public footer', 'Missing');
  }
  if (topDialog && label(topDialog) === 'Add reminder') {
    const lead = byLabel(
      topDialog,
      'button[aria-pressed]',
      'Before the deadline',
    );
    const bar = lead?.parentElement;
    if (bar && !paint(bar) && !hasBorder(bar))
      add('C7 segment track', 'Reminder mode', 'No painted track');
  }

  if (topDialog && label(topDialog) === 'Add channel') {
    const glyphs = new Map<string, string>();
    for (const item of shown(topDialog, row)) {
      const glyph = item.querySelector('svg');
      if (!glyph) continue;
      const path = glyph.innerHTML;
      const name = label(item.querySelector('[data-setting-label]') ?? item);
      const previous = glyphs.get(path);
      if (previous && previous !== name)
        add(
          'C5 duplicate icon',
          `${previous} / ${name}`,
          'Same glyph in different options',
        );
      glyphs.set(path, name);
    }
  }

  if (
    state === 'tasks-composer-assignee' ||
    state === 'tasks-details-recurring'
  ) {
    const canvas = document.createElement('canvas').getContext('2d');
    if (canvas)
      for (const avatar of elements.filter(
        (item) =>
          item.matches('[class*="rounded-full"][class*="bg-"]') &&
          /^\p{L}$/u.test(item.textContent?.trim() ?? '') &&
          (!!item.closest('#task-line') ||
            !!item.closest('[role="dialog"], aside')),
      )) {
        canvas.clearRect(0, 0, 1, 1);
        canvas.fillStyle = getComputedStyle(avatar).backgroundColor;
        canvas.fillRect(0, 0, 1, 1);
        const rgb = [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
        if (Math.max(...rgb) - Math.min(...rgb) < 8)
          add(
            'C5 avatar style',
            label(avatar),
            'Neutral fill instead of a member color',
          );
      }
  }

  const roleStyles = new Map(
    Object.entries(options.roles).map(([role, { size, line, weight }]) => [
      role,
      `${size}/${weight}/${line}px`,
    ]),
  );
  const roleCombinations = new Set(roleStyles.values());
  function inspectTaskTitleSpacing(
    style: CSSStyleDeclaration,
    subject: string,
  ) {
    const { wordSpacing, letterSpacing } = style;
    if (
      [wordSpacing, letterSpacing].some(
        (value) => value !== 'normal' && parseFloat(value) !== 0,
      )
    )
      add(
        'C9 task title spacing',
        subject,
        `Word spacing ${wordSpacing}, letter spacing ${letterSpacing}`,
      );
  }
  for (const title of shown(
    document,
    '#task-title, [data-task-title-mirror], [data-task-title-mirror] mark',
  )) {
    inspectTaskTitleSpacing(
      getComputedStyle(title),
      title.id ? 'Task name' : 'Task name mirror',
    );
    if (title.matches(':placeholder-shown'))
      inspectTaskTitleSpacing(
        getComputedStyle(title, '::placeholder'),
        'Task name placeholder',
      );
  }
  const note =
    'article.text-note, .cm-content, .note-content, [data-note-content]';
  function inspectType(
    element: Element,
    value: string,
    rect: DOMRect,
    style: CSSStyleDeclaration,
    lineHeight = style.lineHeight,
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
    const pair = `${size}/${style.fontWeight}`;
    const combination = `${pair}/${lineHeight}`;
    const samples = (type[combination] ??= []);
    if (samples.length < 4 && !samples.includes(sample)) samples.push(sample);
    const declared =
      element.getAttribute('data-type-role') ??
      [...element.classList]
        .map((name) => name.slice('text-'.length))
        .find(
          (role) =>
            element.classList.contains('text-' + role) && roleStyles.has(role),
        );
    if (
      declared
        ? roleStyles.get(declared) !== combination
        : !roleCombinations.has(combination)
    )
      add(
        'C9 type role',
        `${declared ?? 'Unclassified'} / ${pair} / ${sample}`,
        combination,
      );
  }

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    const value = node.textContent?.trim();
    if (
      !element ||
      !value ||
      !inActiveLayer(element) ||
      element.closest('script, style, title, svg')
    )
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
      !rect.width
    )
      continue;
    const lineHeight = parseFloat(style.lineHeight);
    for (const text of range.getClientRects()) {
      if (!visible(element, text)) continue;
      const scrollPaint = scrollportPaint(element, text);
      if (scrollPaint.height < text.height - tolerance) continue;
      const extra = Number.isFinite(lineHeight)
        ? Math.max(0, (lineHeight - text.height) / 2)
        : 0;
      for (const rule of rules) {
        if (
          layer(rule.owner) !== layer(element) ||
          overlap(rule.left, rule.right, text.left, text.right) < 4
        )
          continue;
        const gap = Math.max(
          text.top - extra - rule.y,
          rule.y - text.bottom - extra,
        );
        if (round(gap) >= 4) continue;
        const x =
          (Math.max(rule.left, text.left) + Math.min(rule.right, text.right)) /
          2;
        const top = document.elementFromPoint(x, rule.y);
        if (
          !top ||
          (!top.contains(rule.owner) &&
            !rule.owner.contains(top) &&
            !element.contains(top))
        )
          continue;
        add(
          'C1 rule clearance',
          `Text: ${value.slice(0, 65)} / ${rule.edge}`,
          `${round(gap)} px gap`,
        );
      }
    }
    let paint = rect;
    for (let box: Element | null = element; box; box = box.parentElement) {
      const clip = box === element ? style : getComputedStyle(box);
      if (clip.textOverflow === 'ellipsis' || clip.webkitLineClamp !== 'none')
        break;
      if (clip.display === 'inline' || clip.display === 'contents') continue;
      const size = bounds(box);
      const left = size.left + box.clientLeft;
      const top = size.top + box.clientTop;
      const x =
        /^(hidden|clip)$/.test(clip.overflowX) &&
        (paint.left < left - tolerance ||
          paint.right > left + box.clientWidth + tolerance);
      const y =
        /^(hidden|clip)$/.test(clip.overflowY) &&
        (paint.top < top - tolerance ||
          paint.bottom > top + box.clientHeight + tolerance);
      if (x || y) {
        add('C1 clipped text', label(element), x ? 'horizontal' : 'vertical');
        break;
      }
      paint = clipToScrollport(paint, box, clip);
      if (clip.position === 'fixed') break;
    }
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
          getComputedStyle(field).lineHeight,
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
          ? ([...(control.labels ?? [])].find(active) ?? control)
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

  return { width, height, coarse, type, findings };
}

export function focusPaint(control: Element) {
  const label =
    control.getAttribute('aria-label') ?? control.textContent?.trim() ?? '';
  const elements = new Set([
    control,
    control.closest('label'),
    control.parentElement,
  ]);
  const paint = [...elements].flatMap((element) => {
    if (!element) return [];
    return [null, '::before', '::after'].map((pseudo) => {
      const style = getComputedStyle(element, pseudo);
      const transparent =
        /^(transparent|rgba\([^)]*,\s*0(?:\.0+)?\)|.*\/\s*0(?:\.0+)?%?\))$/;
      const outline =
        parseFloat(style.outlineWidth) > 0 &&
        style.outlineStyle !== 'none' &&
        !transparent.test(style.outlineColor)
          ? style.outline
          : '';
      const shadow = (style.boxShadow.match(/(?:[^,(]+|\([^)]*\))+/g) ?? [])
        .filter((layer) => {
          const color = layer.match(/\b[a-z]+\([^)]*\)/i)?.[0];
          return (
            layer.trim() !== 'none' && (!color || !transparent.test(color))
          );
        })
        .join(',');
      return (pseudo && style.content === 'none') || (!outline && !shadow)
        ? ''
        : outline + '|' + shadow;
    });
  });
  return { label, paint };
}

export function checkKeyboardFocus(
  before: ReturnType<typeof focusPaint>,
  after: ReturnType<typeof focusPaint>,
): Finding[] {
  if (
    after.paint.some((paint, index) => paint && paint !== before.paint[index])
  )
    return [];
  return [
    {
      rule: 'C10 keyboard focus',
      subject: after.label,
      measurement: 'No visible focus outline or ring',
    },
  ];
}

export function checkCommandRoles(
  snapshot: string,
  commands: readonly string[],
): Finding[] {
  const roles = /^\s*- (menuitemradio|menuitemcheckbox) "([^"]+)"/;
  return snapshot.split('\n').flatMap((line) => {
    const match = roles.exec(line);
    const command = match?.[2];
    if (!command || !commands.includes(command)) return [];
    return [
      {
        rule: 'C10 choice role',
        subject: command,
        measurement: match?.[1] ?? '',
      },
    ];
  });
}
