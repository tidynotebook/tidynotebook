/**
 * The editor theme adapter reads real custom properties.
 *
 * CodeMirror builds its own DOM, so `packages/editor/src/editor-theme.ts`
 * writes presentation in TypeScript with `var(--...)` values. Tailwind emits
 * a theme variable only when something uses it, and `@theme inline` emits
 * none at all, so an adapter can silently read a property that the built
 * stylesheet never declares. That is how the mono font, the sizes, and the
 * radii disappeared once before.
 *
 * This test compiles the one application stylesheet with the Tailwind
 * compiler that the web build uses and asserts that every name the adapter
 * reads is declared. Compiling is deterministic and needs no prior build.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { Window } from 'happy-dom';
import { editorThemeVariables, searchPanelClasses } from '@notesapp/editor';
import {
  avatarClassName,
  badgeClassName,
  bareFieldClassName,
  buttonClassName,
  calendarDayClassName,
  calendarNoteMarkClassName,
  compactButtonVisualClassName,
  controlStripClassName,
  defaultThemeFor,
  edgeControlClassName,
  fieldClassName,
  importedThemeFamily,
  kbdClassName,
  menuSurfaceValues,
  rowClassName,
  selectClassName,
  sidebarViewClassName,
  textAreaClassName,
  readThemeFile,
  scrollbarValue,
  themeFamilies,
  themeFileText,
  themeProperties,
  textRoleClasses,
} from '@notesapp/ui';
import {
  importedPaletteStorageKey,
  inlineImportedFamily,
  themeRegistryData,
} from '../../apps/web/src/lib/first-paint.ts';
import { uiTypeRoles } from '../../tools/ui-type-roles.ts';
import { loadCompiler, webRequire } from './support/tailwind.ts';

const root = resolve(fileURLToPath(import.meta.url), '../../..');
const stylesheet = resolve(root, 'apps/web/src/tailwind.css');
/** Compiles the application stylesheet, with these classes, to plain CSS. */
async function buildCss(candidates: readonly string[] = []): Promise<string> {
  const compile = loadCompiler();
  const source = await readFile(stylesheet, 'utf8');
  const compiler = await compile(source, {
    base: dirname(stylesheet),
    loadStylesheet: async (
      id: string,
      base: string,
    ): Promise<{ path: string; base: string; content: string }> => {
      const path = id.startsWith('.')
        ? resolve(base, id)
        : webRequire.resolve(`${id}/index.css`);
      return {
        path,
        base: dirname(path),
        content: await readFile(path, 'utf8'),
      };
    },
  });
  return compiler.build([...candidates]);
}

const css = await buildCss();
const stylesheetSource = await readFile(stylesheet, 'utf8');

await test('no shipped document holds a colour value of its own', async () => {
  // The theme registry of `@notesapp/ui` is the only place a colour value
  // may live (audit UI-48). The shell document takes its palette from the
  // build step, and the diagram frame receives one in its render request.
  for (const name of [
    'apps/web/index.html',
    'apps/web/src/diagram/frame.html',
  ]) {
    const source = await readFile(resolve(root, name), 'utf8');
    const found = source.match(/#[0-9a-fA-F]{6}\b/g) ?? [];
    assert.deepEqual(found, [], `${name} holds a colour value`);
  }
  const html = await readFile(resolve(root, 'apps/web/index.html'), 'utf8');
  assert.match(html, /__NOTESAPP_THEMES__/);
  assert.match(html, /__NOTESAPP_THEME_COLOUR__/);
});

await test('the shell document states the colour scheme of the first paint', async () => {
  // A browser draws the scrollbar of every region that scrolls, a native
  // control and a remembered field from the colour scheme, and it assumes a
  // light page until the document states one. The script that writes the
  // stored palette therefore states the appearance as well, and the branch
  // that runs when that script fails states the dark default with it.
  const html = await readFile(resolve(root, 'apps/web/index.html'), 'utf8');
  // `apps/web/src/theme-wiring.test.ts` runs the script and holds that the
  // scheme is the appearance of the palette that it paints.
  assert.match(html, /colorScheme = shown;/);
  assert.match(html, /colorScheme = 'dark'/);
  // The scrollbar of the first paint reads the same palette property that the
  // script writes, so the bar never stands in a colour of its own.
  assert.ok(html.includes(`scrollbarColor = '${scrollbarValue}'`));
});

await test('the shell document paints the chosen imported theme from its one key', async () => {
  // Record 0143. The device keeps the palette of the chosen imported theme
  // under one key, and the script of the first paint reads that key and
  // paints it only for the family that it names.
  const html = await readFile(resolve(root, 'apps/web/index.html'), 'utf8');
  assert.ok(
    html.includes(`localStorage.getItem('${importedPaletteStorageKey}')`),
    'the script reads the key of the imported palette',
  );
  assert.match(html, /kept\.family === family/);
});

await test('the built stylesheet declares every variable the editor reads', () => {
  const missing = editorThemeVariables.filter(
    (name) => !new RegExp(`${name}\\s*:`).test(css),
  );
  assert.deepEqual(missing, [], `missing: ${missing.join(', ')}`);
});

await test('the note surface keeps its designed typography', () => {
  assert.match(
    stylesheetSource,
    /--alignment-note-task: calc\(0\.5cap - 2 \* var\(--spacing\)\);/,
  );
  assert.match(css, /--text-note:\s*1rem/);
  assert.match(css, /--text-note--line-height:\s*1\.65/);
  assert.match(css, /--container-note:\s*40rem/);
  assert.match(css, /--text-note-h1:\s*1\.75em/);
  assert.match(css, /--text-note-h2:\s*1\.375em/);
  assert.match(css, /--text-note-h6:\s*1em/);
  assert.match(css, /--text-note-mono:\s*0\.9em/);
  assert.match(css, /--font-weight-note-heading:\s*600/);
});

await test('a first level heading stands clear of a second level one', () => {
  // Issue 238. The first step was 1.5 em and the second 1.25 em, so a first
  // level heading of a note read close to a second level one, in the editor
  // and on the published page alike. Each step is at least an eighth larger
  // than the next, and the first step a quarter larger than the second.
  const steps = [1, 2, 3, 4].map((level) => {
    const found = new RegExp(
      `--text-note-h${String(level)}:\\s*([0-9.]+)em`,
    ).exec(css);
    assert.ok(found !== null, `the stylesheet states no step ${String(level)}`);
    return Number(found[1]);
  });
  const [first = 0, second = 0, third = 0, fourth = 0] = steps;
  assert.ok(first / second >= 1.25, `${String(first)} to ${String(second)}`);
  assert.ok(second / third >= 1.125, `${String(second)} to ${String(third)}`);
  assert.ok(third / fourth >= 1.125, `${String(third)} to ${String(fourth)}`);
});

await test('the named steps of the interface reach the stylesheet', () => {
  // Decision 0065 adds the keyboard step, the dialog radius, the 44 px header
  // and the note measure to the central theme. A utility that reads a step
  // the stylesheet never declares renders nothing at all.
  assert.match(css, /--text-key-cap:\s*0\.6875rem/);
  assert.match(css, /--text-key-cap--line-height:\s*1rem/);
  assert.match(css, /--radius-xl:\s*0\.75rem/);
  assert.match(css, /--spacing-header:\s*2\.75rem/);
});

await test('touch form labels and fields share the computed body size', async () => {
  const built = await buildCss([
    'text-label',
    'text-secondary',
    ...fieldClassName().split(' '),
  ]);
  for (const touch of [false, true]) {
    const browser = new Window({
      width: 390,
      settings: { navigator: { maxTouchPoints: touch ? 1 : 0 } },
    });
    try {
      assert.equal(browser.matchMedia('(pointer: coarse)').matches, touch);
      const document = browser.document;
      const style = document.createElement('style');
      // This style engine does not support Tailwind's layers and preflight.
      // Give the font fixture the compiled token and font rules unchanged.
      const variables = built.split('@layer base {')[0] ?? '';
      const fontRules = ['text-label', 'text-body', 'text-secondary'].map(
        (name) => {
          const rule = new RegExp(`\\.${name}\\s*\\{([^}]+)\\}`).exec(built);
          assert.ok(rule?.[0]);
          // Happy DOM cannot resolve Tailwind's nested fallback for unset overrides.
          // These override properties are not set in this isolated fixture.
          return rule[0].replace(
            /var\(--tw-(?:leading|font-weight),\s*(var\(--[a-z-]+\))\)/g,
            '$1',
          );
        },
      );
      const fontVariables = variables.match(
        /--text-(?:label|body|secondary)(?:--line-height|--font-weight)?:[^;]+;/g,
      );
      assert.ok(fontVariables);
      style.textContent = `:root { ${fontVariables.join(' ')} } ${fontRules.join(' ')}
        `;
      document.head.append(style);
      const form = document.createElement('form');
      const label = document.createElement('label');
      label.className = 'text-label';
      label.textContent = 'Server';
      const field = document.createElement('input');
      field.className = fieldClassName();
      field.value = 'smtp.example.com';
      label.append(field);
      const help = document.createElement('p');
      help.className = 'text-secondary';
      help.textContent = 'TLS protects the connection.';
      form.append(label, help);
      document.body.append(form);
      const labelStyle = browser.getComputedStyle(label);
      const fieldStyle = browser.getComputedStyle(field);
      assert.equal(labelStyle.fontSize, '14px');
      assert.equal(fieldStyle.fontSize, '14px');
      if (touch) {
        assert.equal(labelStyle.fontSize, fieldStyle.fontSize);
        assert.equal(labelStyle.lineHeight, '20px');
        assert.equal(
          fieldStyle.lineHeight.endsWith('px')
            ? Number.parseFloat(fieldStyle.lineHeight)
            : Number.parseFloat(fieldStyle.lineHeight) *
                Number.parseFloat(fieldStyle.fontSize),
          20,
        );
      }
      assert.equal(browser.getComputedStyle(help).fontSize, '13px');
      assert.equal(browser.getComputedStyle(help).lineHeight, '20px');
    } finally {
      await browser.happyDOM.close();
    }
  }
});

await test('shared touch roles set the full size, line height, and weight', async () => {
  const built = await buildCss(
    Object.values(textRoleClasses).flatMap((value) => value.split(' ')),
  );
  const variables = built.split('@layer base {')[0] ?? '';
  const browser = new Window({
    width: 390,
    settings: { navigator: { maxTouchPoints: 1 } },
  });
  try {
    const style = browser.document.createElement('style');
    const rules = Object.entries(textRoleClasses).map(([, classes]) => {
      const name = classes.split(' ')[0];
      const rule = new RegExp(`\\.${name}\\s*\\{([^}]+)\\}`).exec(built);
      assert.ok(rule?.[0], `${name} reaches the compiled stylesheet`);
      // Happy DOM cannot resolve Tailwind's nested fallback for unset overrides.
      // These override properties are not set in this isolated fixture.
      return rule[0].replace(
        /var\(--tw-(?:leading|font-weight),\s*(var\(--[a-z-]+\))\)/g,
        '$1',
      );
    });
    const fontVariables = variables.match(
      /--text-[a-z-]+(?:--line-height|--font-weight)?:[^;]+;/g,
    );
    assert.ok(fontVariables);
    style.textContent = `:root { ${fontVariables.join(' ')} } ${rules.join(' ')}`;
    browser.document.head.append(style);
    for (const [role, classes] of Object.entries(textRoleClasses)) {
      const element = browser.document.createElement('span');
      element.className = classes;
      browser.document.body.append(element);
      const expected = uiTypeRoles[classes.split(' ')[0]?.slice(5) ?? ''];
      assert.ok(expected);
      const computed = browser.getComputedStyle(element);
      assert.equal(Number.parseFloat(computed.fontSize), expected.size, role);
      assert.equal(Number.parseFloat(computed.lineHeight), expected.line, role);
      assert.equal(Number(computed.fontWeight), expected.weight, role);
    }
  } finally {
    await browser.happyDOM.close();
  }
});

await test('the design system lists each UI type role', async () => {
  const guide = await readFile(
    resolve(root, 'docs/development/design-system.md'),
    'utf8',
  );
  const sizes = new Set(Object.values(uiTypeRoles).map(({ size }) => size));
  assert.ok(sizes.size <= 6);
  for (const [role, { size, line, weight }] of Object.entries(uiTypeRoles)) {
    assert.equal(line % 4, 0, role);
    const name = `\`text-${role}\``;
    const row = guide.split('\n').find((line) => line.includes(`| ${name}`));
    assert.ok(row, role);
    const [, , utility, fine, narrowCoarse] = row
      .split('|')
      .map((cell) => cell.trim());
    assert.equal(utility, name);
    assert.equal(fine, `${size} px / ${line} px / ${weight}`);
    assert.equal(narrowCoarse, fine);
  }
});

await test('the footer of a note gives its row to the text on a phone', async () => {
  const built = await buildCss(['coarse:max-md:hidden']);
  assert.match(
    built,
    /@media \(pointer: coarse\)\s*\{\s*@media \(width < 48rem\)\s*\{\s*\.coarse\\:max-md\\:hidden\s*\{\s*display: none/,
  );
});

await test('every class of every control recipe reaches the built stylesheet', async () => {
  // Tailwind reads the source text to decide which utilities to emit. The
  // button recipe built its hover and its disabled classes from a prefix and
  // a name, so the group hover of a compact primary or danger button and the
  // disabled surface of a secondary button were never emitted.
  const assets = resolve(root, 'apps/web/dist/web/assets');
  const built = (
    await Promise.all(
      (await readdir(assets))
        .filter((name) => name.endsWith('.css'))
        .map((name) => readFile(resolve(assets, name), 'utf8')),
    )
  ).join('\n');
  const variants = ['primary', 'secondary', 'ghost', 'danger'] as const;
  const answers: string[] = [];
  for (const variant of variants)
    for (const tone of [undefined, 'danger'] as const)
      for (const size of ['compact', 'default'] as const)
        for (const iconOnly of [false, true]) {
          for (const compact of [false, true])
            answers.push(
              buttonClassName({ variant, tone, size, iconOnly, compact }),
            );
          answers.push(
            compactButtonVisualClassName({ variant, tone, size, iconOnly }),
          );
        }
  for (const selected of [false, true])
    for (const interactive of [false, true])
      for (const danger of [false, true])
        for (const inset of [false, true])
          answers.push(rowClassName({ selected, interactive, danger, inset }));
  for (const current of [false, true])
    answers.push(sidebarViewClassName({ current }));
  for (const invalid of [false, true])
    answers.push(fieldClassName({ invalid }), textAreaClassName({ invalid }));
  for (const selected of [false, true])
    for (const today of [false, true])
      for (const inMonth of [false, true])
        answers.push(calendarDayClassName({ selected, today, inMonth }));
  for (const edge of ['start', 'end'] as const)
    for (const mark of ['icon', 'avatar'] as const)
      answers.push(edgeControlClassName({ edge, mark }));
  answers.push(
    avatarClassName(),
    badgeClassName(),
    bareFieldClassName(),
    calendarNoteMarkClassName(),
    controlStripClassName(),
    kbdClassName(),
    selectClassName(),
  );
  // A marker class selects nothing by itself.
  const markers = new Set([
    'group',
    'ui-button',
    'ui-calendar-day',
    'ui-field',
    'ui-bare-field', // A borderless search control uses its parent inset.
    'ui-icon-button',
    'ui-select',
    'ui-tree-row',
  ]);
  const missing = new Set<string>();
  for (const answer of answers)
    for (const name of answer.split(' ').filter(Boolean)) {
      if (markers.has(name)) continue;
      const selector = `.${name.replace(/[^a-zA-Z0-9_-]/g, (character) => `\\${character}`)}`;
      if (!built.includes(selector)) missing.add(name);
    }
  assert.deepEqual([...missing].sort(), []);
});

await test('the compact tree spacing reaches the built stylesheet', async () => {
  const assets = resolve(root, 'apps/web/dist/web/assets');
  const stylesheets = (await readdir(assets)).filter((name) =>
    name.endsWith('.css'),
  );
  const spacing = (
    await Promise.all(
      stylesheets.map((name) => readFile(resolve(assets, name), 'utf8')),
    )
  ).join('\n');
  assert.ok(spacing.includes('.gap-0\\.5'), 'parent-owned sibling gap');
  assert.ok(spacing.includes('.gap-1'), 'parent-owned branch gap');
  assert.ok(spacing.includes('.w-5'), 'shared indent slot');
});

await test('the one vendored face is declared and its files are served', async () => {
  // Decision 0061. The stylesheet is the one file that may declare a face, so
  // a missing declaration or a missing file leaves the product in the system
  // stack on every device and nothing else would report it.
  assert.match(css, /--font-sans:\s*'Geist',/);
  assert.match(css, /--font-mono:\s*'Geist Mono',/);
  const faces = [...css.matchAll(/@font-face\s*\{[^}]*\}/g)].map(
    (found) => found[0],
  );
  assert.equal(faces.length, 6, 'the count of declared faces');
  const files = new Set<string>();
  for (const face of faces) {
    assert.match(face, /font-display:\s*swap/, face);
    assert.match(face, /font-weight:\s*100 900/, face);
    assert.match(face, /unicode-range:/, face);
    const source = /url\('(\/fonts\/[^']+)'\)/.exec(face);
    assert.ok(source !== null, face);
    files.add(source[1] ?? '');
  }
  assert.equal(files.size, 6, 'one file per declared face');
  for (const file of files) {
    const bytes = await readFile(resolve(root, 'apps/web/public', `.${file}`));
    assert.ok(bytes.byteLength > 0, file);
  }
});

await test('every palette fallback of the stylesheet is the registry value', () => {
  // Decision 0062. The literal fallbacks keep the first paint correct before
  // the inline script runs, so they are a second copy of the Default dark
  // palette. This test is what stops that copy from drifting.
  const registry = new Map(themeProperties(defaultThemeFor('dark')));
  const block = [
    ...stylesheetSource.matchAll(/@theme inline \{([\s\S]*?)\n\}/g),
  ].find((part) => part[1]?.includes('--color-app:'));
  assert.ok(block !== undefined, 'the stylesheet states no inline theme block');
  const declarations = [
    ...(block[1] ?? '').matchAll(/var\((--notes-[a-z-]+),\s*(#[0-9a-f]{6})\)/g),
  ];
  assert.ok(declarations.length > 0, 'no palette fallback was read');
  for (const [, property, fallback] of declarations) {
    const expected = registry.get(property ?? '');
    assert.ok(expected !== undefined, `${property ?? ''} is not a token`);
    assert.equal(fallback, expected, property ?? '');
  }
  // Every palette name of the block carries a fallback, so none of them can
  // slip past the check above by stating no value at all.
  const named = [
    ...(block[1] ?? '').matchAll(/var\((--notes-(?!row-text-)[a-z-]+)/g),
  ];
  assert.equal(named.length, declarations.length, 'a fallback is missing');
});

/** What the first paint script wrote on the root element of the page. */
type FirstPaint = {
  readonly attributes: Map<string, string>;
  readonly style: Map<string, string>;
};

/**
 * Runs the script of the first paint of the shell document, as the build
 * writes it, against stored settings and a device preference.
 *
 * The script runs before any module, so its own text is what a person gets.
 * The sandbox gives it the four things it reads: local storage, the media
 * query of the device, the root element and the colour meta element.
 */
function firstPaint(
  stored: Readonly<Record<string, string>>,
  deviceDark: boolean,
): FirstPaint {
  const html = readFileSync(resolve(root, 'apps/web/index.html'), 'utf8');
  const script =
    [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find((match) =>
      match[1]?.includes('__NOTESAPP_THEMES__'),
    )?.[1] ?? '';
  assert.ok(script.includes('__NOTESAPP_THEMES__'));
  const attributes = new Map<string, string>();
  const style = new Map<string, string>();
  const element = {
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    style: new Proxy(
      { setProperty: (name: string, value: string) => style.set(name, value) },
      {
        set: (target, name, value) => {
          style.set(String(name), String(value));
          return true;
        },
      },
    ),
  };
  runInNewContext(script.replace('__NOTESAPP_THEMES__', themeRegistryData()), {
    localStorage: { getItem: (key: string) => stored[key] ?? null },
    window: { matchMedia: () => ({ matches: deviceDark }) },
    document: { documentElement: element, querySelector: () => null },
  });
  return { attributes, style };
}

await test('the first paint states the appearance of the variant it paints', () => {
  // Nord publishes a dark palette alone. A light choice paints that palette,
  // so the page states dark, as `applyTheme` does once React runs.
  const nord = firstPaint(
    { 'notesapp.theme': 'light', 'notesapp.theme-family': 'nord' },
    false,
  );
  const nordPalette = themeFamilies.find(
    (family) => family.id === 'nord',
  )?.variants;
  assert.deepEqual(
    nordPalette?.map((variant) => variant.appearance),
    ['dark'],
  );
  assert.equal(nord.attributes.get('data-theme-id'), nordPalette?.[0]?.id);
  assert.equal(nord.attributes.get('data-theme'), 'dark');
  assert.equal(nord.style.get('colorScheme'), 'dark');
  // An imported theme with a dark palette alone does the same (record 0143).
  const read = readThemeFile(
    themeFileText({
      id: 'night',
      name: 'Night',
      source: { project: 'Night', url: '', licence: '' },
      variants: nordPalette ?? [],
    }),
  );
  assert.ok(read.ok);
  const imported = importedThemeFamily('custom-night', read.theme);
  const night = firstPaint(
    {
      'notesapp.theme': 'system',
      'notesapp.theme-family': imported.id,
      [importedPaletteStorageKey]: inlineImportedFamily(imported),
    },
    false,
  );
  assert.equal(night.attributes.get('data-theme-id'), 'custom-night-dark');
  assert.equal(night.attributes.get('data-theme'), 'dark');
  assert.equal(night.style.get('colorScheme'), 'dark');
  // A family with both palettes paints the one that the device asks for.
  const github = firstPaint(
    { 'notesapp.theme': 'system', 'notesapp.theme-family': 'github' },
    false,
  );
  assert.equal(github.attributes.get('data-theme'), 'light');
  assert.equal(github.style.get('colorScheme'), 'light');
});

await test('cached imported palettes keep their old property positions', () => {
  const original = themeFamilies[0];
  assert.ok(original);
  const read = readThemeFile(themeFileText(original));
  assert.ok(read.ok);
  const family = importedThemeFamily('custom-cached', read.theme);
  const shown = family.variants[0];
  assert.ok(shown);
  for (const length of [38, 41]) {
    const variants = Object.fromEntries(
      family.variants.map((theme) => [
        theme.appearance,
        {
          id: theme.id,
          values: themeProperties(theme)
            .slice(0, length)
            .map(([, value]) => value),
        },
      ]),
    );
    const paint = firstPaint(
      {
        'notesapp.theme': shown.appearance,
        'notesapp.theme-family': family.id,
        [importedPaletteStorageKey]: JSON.stringify({
          family: family.id,
          variants,
          file: themeFileText(family),
        }),
      },
      shown.appearance === 'dark',
    );
    assert.equal(paint.style.get('--notes-bg'), shown.tokens.background);
    assert.equal(
      paint.style.get('--notes-syntax-keyword'),
      shown.syntax.keyword,
    );
    assert.equal(paint.style.has('--notes-surface-overlay'), length === 41);
    assert.equal(paint.style.has('--notes-overlay-hover-text-muted'), false);
    for (const value of paint.style.values())
      assert.equal(typeof value, 'string');
  }
});

await test('the style of a menu that no class reaches reads the variables of its classes', async () => {
  // Review of issue 247: the completion list of the editor wrote the values
  // of the menu surface by hand. One table of `packages/ui` states each class
  // and its value, and each value reads the variable that its class reads.
  for (const part of menuSurfaceValues) {
    const compiled = await buildCss(part.classes.split(' '));
    const names = [...part.value.matchAll(/var\((--[\w-]+)\)/g)].map(
      (found) => found[1] ?? '',
    );
    assert.ok(names.length > 0, part.value);
    for (const name of names) {
      assert.ok(stylesheetSource.includes(name), `${name} is in the theme`);
      assert.ok(
        compiled.includes(`var(${name}`) ||
          part.classes.split(' ').some((token) => `--${token}` === name),
        `${part.classes} reads ${name}`,
      );
    }
  }
});

await test('the find panel layout utilities reach the served stylesheet', async () => {
  const assets = resolve(root, 'apps/web/dist/web/assets');
  const served = (
    await Promise.all(
      (await readdir(assets))
        .filter((name) => name.endsWith('.css'))
        .map((name) => readFile(resolve(assets, name), 'utf8')),
    )
  ).join('\n');
  for (const classes of Object.values(searchPanelClasses))
    for (const name of classes.split(' ')) {
      const selector = `.${name.replace(/[^a-zA-Z0-9_-]/g, (character) => `\\${character}`)}`;
      assert.ok(
        served.includes(selector),
        `${name} is missing from the editor layout`,
      );
    }
});
