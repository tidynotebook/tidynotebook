/**
 * UI theme unit tests.
 *
 * Appearance resolution is a pure truth table. Contrast is checked per
 * surface, for the pairs the application actually renders, so the rules in
 * the module doc and the code agree. The surface list holds the five fills a
 * screen can paint: the page background, the sidebar surface, the card, and
 * the hover and active states of a row.
 *
 * Every check runs for every theme in the registry, so a new theme file is
 * held to the same rules as the ones that ship today and no variant can
 * reach a screen without meeting them.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyTheme,
  colourSchemeProperty,
  contrastRatio,
  derivedPropertyName,
  derivedPropertyNames,
  derivedValue,
  fillHoverShift,
  mixHexColors,
  parseAppearanceChoice,
  parseHexColor,
  relativeLuminance,
  resolveAppearance,
  scrollbarProperty,
  scrollbarValue,
  shiftAwayFrom,
  syntaxPropertyName,
  textContrastMinimum,
  syntaxPropertyNames,
  themePropertyName,
  themePropertyNames,
  toneSurfaceBlend,
  priorityProperty,
  priorityText,
  textMinimum,
  textSurfaceNames,
  themeProperties,
  type Theme,
} from './theme.ts';
import { themeProblems } from './theme-rules.ts';
import {
  defaultThemeFamilyId,
  defaultThemeFor,
  findTheme,
  findThemeFamily,
  parseThemeFamilyId,
  themeFamilies,
  themeFor,
  themes,
} from './themes/index.ts';
import { accents, themeAccent, withAccent } from './themes/accents.ts';

await test('system choice follows the device preference', () => {
  assert.equal(resolveAppearance('system', true), 'dark');
  assert.equal(resolveAppearance('system', false), 'light');
});

await test('explicit choice wins over the device preference', () => {
  assert.equal(resolveAppearance('light', true), 'light');
  assert.equal(resolveAppearance('light', false), 'light');
  assert.equal(resolveAppearance('dark', true), 'dark');
  assert.equal(resolveAppearance('dark', false), 'dark');
});

await test('unknown stored values fall back to system', () => {
  assert.equal(parseAppearanceChoice('light'), 'light');
  assert.equal(parseAppearanceChoice('dark'), 'dark');
  assert.equal(parseAppearanceChoice('system'), 'system');
  assert.equal(parseAppearanceChoice(undefined), 'system');
  assert.equal(parseAppearanceChoice('midnight'), 'system');
  assert.equal(parseAppearanceChoice(42), 'system');
});

await test('hex parsing accepts only six digit colors', () => {
  assert.deepEqual(parseHexColor('#1a1b26'), [26 / 255, 27 / 255, 38 / 255]);
  assert.equal(parseHexColor('#fff'), null);
  assert.equal(parseHexColor('1a1b26'), null);
  assert.equal(parseHexColor('#zzzzzz'), null);
});

await test('luminance and contrast match known anchors', () => {
  assert.equal(relativeLuminance('#000000'), 0);
  assert.equal(relativeLuminance('#ffffff'), 1);
  assert.equal(contrastRatio('#000000', '#ffffff'), 21);
  assert.equal(contrastRatio('#1a1b26', '#1a1b26'), 1);
  assert.ok(Number.isNaN(contrastRatio('#fff', '#ffffff')));
});

for (const theme of themes) {
  await test(`${theme.id} meets every rule of a palette`, () => {
    // One rule set holds the registry and every imported theme, so a failure
    // here names the colour and the fill in the words a person reads on import.
    assert.deepEqual(
      themeProblems(theme).map((problem) => problem.message),
      [],
    );
  });

  await test(`${theme.id} states every colour as a six digit hex value`, () => {
    for (const property of themePropertyNames)
      assert.ok(
        parseHexColor(theme.tokens[property]) !== null,
        `${property} in ${theme.id}`,
      );
    for (const property of derivedPropertyNames)
      assert.ok(
        parseHexColor(derivedValue(theme.tokens, property)) !== null,
        `${property} in ${theme.id}`,
      );
    for (const property of syntaxPropertyNames)
      assert.ok(
        parseHexColor(theme.syntax[property]) !== null,
        `${property} in ${theme.id}`,
      );
  });
}

await test('the high contrast family is far above the minimum, with each accent', () => {
  const family = findThemeFamily('contrast');
  assert.equal(family?.variants.length, 2);
  for (const plain of family?.variants ?? [])
    for (const accent of [
      themeAccent,
      ...accents.map(({ id }) => id),
      '#ffff33',
      '#0000ff',
    ]) {
      const { tokens, syntax } = withAccent(plain, accent);
      const at = `${plain.id} with ${accent}`;
      for (const surface of [
        'background',
        'surface',
        'surfaceCard',
        'surfaceHover',
        'surfaceActive',
      ] as const)
        for (const text of [
          tokens.text,
          tokens.textStrong,
          tokens.textMuted,
          tokens.accentText,
          tokens.successText,
          tokens.dangerText,
          ...Object.values(syntax),
        ])
          assert.ok(
            contrastRatio(text, tokens[surface]) >= 7,
            `${text} on ${surface} of ${at}`,
          );
      assert.ok(contrastRatio(tokens.accentOnFill, tokens.accentFill) >= 7, at);
      assert.ok(contrastRatio(tokens.onDanger, tokens.dangerFill) >= 7, at);
      for (const page of ['background', 'surface'] as const)
        assert.ok(contrastRatio(tokens.borderSubtle, tokens[page]) >= 3, at);
      const overlay = derivedValue(tokens, 'surfaceOverlay');
      const edge = derivedValue(tokens, 'borderOverlay');
      assert.ok(contrastRatio(edge, overlay) >= 3, at);
      const notice = derivedValue(tokens, 'accentSurface');
      for (const text of [tokens.accentText, tokens.textMuted])
        assert.ok(contrastRatio(text, notice) >= 7, `the notice of ${at}`);
      const properties = new Map(themeProperties(withAccent(plain, accent)));
      for (const name of [
        'overlayHover',
        'overlaySelected',
        'cardRaisedHover',
        'cardRaisedSelected',
      ] as const) {
        const fill = derivedValue(tokens, name);
        assert.ok(contrastRatio(tokens.accentText, fill) >= 7, at);
        for (const tone of ['muted', 'accent', 'success', 'danger']) {
          const text = properties.get(
            `${derivedPropertyName(name)}-text-${tone}`,
          );
          assert.ok(contrastRatio(text ?? '', fill) >= 7, `${tone} of ${at}`);
        }
      }
      for (const page of ['background', 'surface', 'surfaceHover'] as const)
        for (const share of [0.22, 0.4]) {
          const tint = mixHexColors(tokens.focus, tokens[page], share) ?? '';
          assert.ok(contrastRatio(tokens.text, tint) >= 7, at);
          for (const code of Object.values(syntax))
            assert.ok(contrastRatio(code, tint) >= 4.5, `${code} in ${at}`);
        }
    }
});

await test('an accent shows on a theme whose quiet text is just above 7', () => {
  const plain = findTheme('contrast-light');
  assert.ok(plain !== null);
  const surface = '#fdfdfd';
  const tokens = {
    ...plain.tokens,
    surface,
    surfaceHover: surface,
    surfaceActive: surface,
    textMuted: '#545454',
  };
  for (const accentText of ['#0b3d91', '#5a5a00']) {
    const theme: Theme = { ...plain, tokens: { ...tokens, accentText } };
    for (const { id } of accents) {
      const shown: Theme['tokens'] = withAccent(theme, id).tokens;
      assert.notEqual(shown.accentText, accentText, id);
      const notice = derivedValue(shown, 'accentSurface');
      assert.ok(contrastRatio(shown.textMuted, notice) >= 4.5, id);
    }
  }
});

await test('day and night keep the values of the design table', () => {
  const day = findTheme('tokyo-night-day');
  const night = findTheme('tokyo-night-night');
  assert.ok(day !== null && night !== null);
  assert.equal(day.tokens.text, '#3760bf');
  assert.equal(day.tokens.background, '#e1e2e7');
  assert.equal(day.tokens.surface, '#d0d5e3');
  assert.equal(night.tokens.background, '#1a1b26');
  assert.equal(night.tokens.surface, '#16161e');
  assert.equal(night.tokens.text, '#c0caf5');
});

await test('every family is identified once and names its source', () => {
  const seen = new Set<string>();
  for (const family of themeFamilies) {
    assert.ok(!seen.has(family.id), `${family.id} is registered twice`);
    seen.add(family.id);
    assert.ok(family.name !== '');
    assert.ok(family.source.project !== '');
    assert.ok(family.source.url.startsWith('https://'));
    assert.ok(family.source.licence !== '');
    assert.ok(family.variants.length > 0);
    assert.ok(family.variants.length <= 2);
  }
});

await test('a family of this application names its repository', () => {
  for (const id of ['default', 'ink']) {
    const family = themeFamilies.find((candidate) => candidate.id === id);
    assert.equal(
      family?.source.url,
      'https://github.com/tidynotebook/tidynotebook',
    );
    // The palettes of this repository carry its license.
    assert.equal(family?.source.licence, 'AGPL-3.0-only');
  }
});

await test('every variant belongs to its family and is identified once', () => {
  const seen = new Set<string>();
  for (const family of themeFamilies) {
    const appearances = new Set<string>();
    for (const variant of family.variants) {
      assert.ok(!seen.has(variant.id), `${variant.id} is registered twice`);
      seen.add(variant.id);
      assert.equal(variant.family, family.id);
      assert.ok(!appearances.has(variant.appearance), `${family.id} repeats`);
      appearances.add(variant.appearance);
    }
  }
  assert.equal(seen.size, themes.length);
});

await test('a family answers both appearances', () => {
  for (const family of themeFamilies) {
    for (const appearance of ['light', 'dark'] as const) {
      const theme = themeFor(family.id, appearance);
      assert.equal(theme.family, family.id);
    }
  }
});

await test('an unknown family falls back to the default one', () => {
  assert.equal(themeFor('neon', 'dark').family, defaultThemeFamilyId);
  assert.equal(parseThemeFamilyId('neon'), defaultThemeFamilyId);
  assert.equal(parseThemeFamilyId(42), defaultThemeFamilyId);
  assert.equal(parseThemeFamilyId('nord'), 'nord');
  assert.equal(findThemeFamily('neon'), null);
  assert.equal(findTheme('neon'), null);
  assert.equal(defaultThemeFor('dark').id, 'default-dark');
  assert.equal(defaultThemeFor('light').id, 'default-light');
});

await test('a blend takes the stated share of the first colour', () => {
  assert.equal(mixHexColors('#000000', '#ffffff', 0), '#ffffff');
  assert.equal(mixHexColors('#000000', '#ffffff', 1), '#000000');
  assert.equal(mixHexColors('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(mixHexColors('#fff', '#ffffff', 0.5), null);
  assert.equal(mixHexColors('#ffffff', 'white', 0.5), null);
});

await test('a palette with an unreadable edge falls back to the quiet edge', () => {
  const tokens = { ...defaultThemeFor('dark').tokens, border: 'rebeccapurple' };
  assert.equal(derivedValue(tokens, 'borderLine'), tokens.borderSubtle);
});

await test('a shift moves a colour away from its background', () => {
  // A light background darkens, a dark background lightens, and the share is
  // taken out of what is left, so neither direction can leave the range.
  assert.equal(shiftAwayFrom('#808080', '#ffffff', 0.5), '#404040');
  assert.equal(shiftAwayFrom('#808080', '#000000', 0.5), '#c0c0c0');
  assert.equal(shiftAwayFrom('#000000', '#ffffff', 0.5), '#000000');
  assert.equal(shiftAwayFrom('#ffffff', '#000000', 0.5), '#ffffff');
  assert.equal(shiftAwayFrom('#808080', '#ffffff', 0), '#808080');
  assert.equal(shiftAwayFrom('#fff', '#000000', 0.5), null);
  assert.equal(shiftAwayFrom('#808080', 'white', 0.5), null);
});

await test('a palette with an unreadable fill keeps that fill on hover', () => {
  const base = defaultThemeFor('dark').tokens;
  const tokens = { ...base, accentFill: 'rebeccapurple' };
  assert.equal(derivedValue(tokens, 'accentFillHover'), 'rebeccapurple');
});

await test('the hover shift is the one step of every control fill', () => {
  const tokens = defaultThemeFor('light').tokens;
  assert.equal(
    derivedValue(tokens, 'accentFillHover'),
    shiftAwayFrom(tokens.accentFill, tokens.background, fillHoverShift),
  );
  assert.equal(
    derivedValue(tokens, 'dangerFillHover'),
    shiftAwayFrom(tokens.dangerFill, tokens.background, fillHoverShift),
  );
});

await test('the tone blend is the one step of every tone surface', () => {
  const tokens = defaultThemeFor('light').tokens;
  for (const [tone, surface] of [
    ['accentText', 'accentSurface'],
    ['successText', 'successSurface'],
    ['dangerText', 'dangerSurface'],
  ] as const) {
    assert.equal(
      derivedValue(tokens, surface),
      mixHexColors(tokens[tone], tokens.background, toneSurfaceBlend),
    );
  }
});

await test('a highlight is seen on the page and its text is readable', () => {
  for (const theme of themes) {
    const fill = derivedValue(theme.tokens, 'markSurface');
    const seen = contrastRatio(fill, theme.tokens.background);
    assert.ok(seen >= 1.3, `${theme.id}: ${String(seen)}`);
    const read = contrastRatio(theme.tokens.textStrong, fill);
    assert.ok(read >= textContrastMinimum, `${theme.id}: ${String(read)}`);
  }
});

await test('a palette with an unreadable tone keeps the page behind it', () => {
  const base = defaultThemeFor('dark').tokens;
  const tokens = { ...base, dangerText: 'rebeccapurple' };
  assert.equal(derivedValue(tokens, 'dangerSurface'), tokens.background);
});

await test('the default action is ink and the blue carries meaning', () => {
  // The fill of the one action is near black on the light page and near white
  // on the dark page, and the blue stays where colour states a meaning that no
  // shape states: the link and the focus ring.
  const light = defaultThemeFor('light').tokens;
  const dark = defaultThemeFor('dark').tokens;
  assert.ok(relativeLuminance(light.accentFill) < 0.05, 'the light ink fill');
  assert.ok(relativeLuminance(dark.accentFill) > 0.8, 'the dark ink fill');
  assert.notEqual(light.accentFill, light.focus);
  assert.notEqual(dark.accentFill, dark.focus);
  assert.equal(light.accentText, '#1a63c4');
  assert.equal(dark.accentText, '#6fa8f5');
});

await test('every accent can be read on every theme', () => {
  const extremes = ['#000000', '#ffffff', '#ffff00', '#0000ff', '#808080'];
  for (const theme of themes)
    for (const accent of [...accents.map(({ id }) => id), ...extremes]) {
      assert.deepEqual(
        themeProblems(withAccent(theme, accent)),
        [],
        `${accent} on ${theme.id}`,
      );
    }
});

await test('selected text can be read with every accent', () => {
  const contrast = (tokens: Theme['tokens'], share: number) =>
    contrastRatio(
      tokens.text,
      mixHexColors(tokens.focus, tokens.background, share) ?? tokens.text,
    );
  for (const theme of themes)
    for (const accent of [...accents.map(({ id }) => id), '#ffffff', '#000000'])
      for (const share of [0.22, 0.4])
        assert.ok(
          contrast(withAccent(theme, accent).tokens, share) >=
            Math.min(textContrastMinimum, contrast(theme.tokens, share)),
          `${accent} on ${theme.id} at ${String(share)}`,
        );
});

await test('an accent that this release does not know changes nothing', () => {
  const theme = defaultThemeFor('light');
  assert.equal(withAccent(theme, themeAccent), theme);
  assert.equal(withAccent(theme, 'teal'), theme);
  assert.equal(withAccent(theme, '#fff'), theme);
});

await test('black and white takes the text colour for the button', () => {
  const { tokens } = withAccent(defaultThemeFor('light'), 'neutral');
  assert.equal(tokens.accentFill, tokens.textStrong);
  assert.notEqual(tokens.accentText, tokens.textStrong);
});

await test('themePropertyName maps every token to one property', () => {
  assert.equal(themePropertyName('surface'), '--notes-surface');
  assert.equal(themePropertyName('background'), '--notes-bg');
  assert.equal(themePropertyName('focus'), '--notes-focus');
  assert.equal(themePropertyName('scrim'), '--notes-scrim');
  assert.equal(themePropertyName('dangerFill'), '--notes-danger-fill');
  assert.equal(themePropertyName('onDanger'), '--notes-on-danger');
  assert.equal(syntaxPropertyName('keyword'), '--notes-syntax-keyword');
  const seen = new Set<string>();
  for (const name of themePropertyNames) {
    const property = themePropertyName(name);
    assert.ok(property.startsWith('--notes-'));
    assert.ok(!seen.has(property), `${property} is written twice`);
    seen.add(property);
  }
  assert.equal(derivedPropertyName('borderLine'), '--notes-border-line');
  assert.equal(
    derivedPropertyName('accentFillHover'),
    '--notes-accent-fill-hover',
  );
  assert.equal(
    derivedPropertyName('dangerFillHover'),
    '--notes-danger-fill-hover',
  );
  assert.equal(derivedPropertyName('accentSurface'), '--notes-accent-surface');
  assert.equal(
    derivedPropertyName('successSurface'),
    '--notes-success-surface',
  );
  assert.equal(derivedPropertyName('dangerSurface'), '--notes-danger-surface');
  for (const name of derivedPropertyNames) {
    const property = derivedPropertyName(name);
    assert.ok(property.startsWith('--notes-'));
    assert.ok(!seen.has(property), `${property} is written twice`);
    seen.add(property);
  }
  for (const name of syntaxPropertyNames) {
    const property = syntaxPropertyName(name);
    assert.ok(!seen.has(property), `${property} is written twice`);
    seen.add(property);
  }
});

await test('applying a theme writes every property and both attributes', () => {
  const theme: Theme = defaultThemeFor('dark');
  const attributes = new Map<string, string>();
  const properties = new Map<string, string>();
  applyTheme(
    {
      setAttribute: (key, value) => attributes.set(key, value),
      setProperty: (key, value) => properties.set(key, value),
    },
    theme,
  );
  assert.equal(attributes.get('data-theme'), 'dark');
  assert.equal(attributes.get('data-theme-id'), theme.id);
  assert.deepEqual(
    properties,
    new Map([
      ...themeProperties(theme),
      [colourSchemeProperty, 'dark'],
      [scrollbarProperty, scrollbarValue],
    ]),
  );
  assert.equal(properties.get('--notes-bg'), theme.tokens.background);
  assert.equal(
    properties.get('--notes-border-line'),
    derivedValue(theme.tokens, 'borderLine'),
  );
  assert.equal(properties.get('--notes-syntax-comment'), theme.syntax.comment);
});

await test('the scrollbar takes the component edge of the palette', () => {
  // A scrollbar is a control that a person must see and grab, so its thumb is
  // the edge token that every palette holds to the non-text minimum. The
  // value names the property instead of copying a colour, so one write
  // follows every theme change.
  assert.equal(scrollbarValue, 'var(--notes-border) transparent');
  const properties = new Map<string, string>();
  applyTheme(
    {
      setAttribute: () => undefined,
      setProperty: (key, value) => properties.set(key, value),
    },
    defaultThemeFor('dark'),
  );
  assert.equal(properties.get(scrollbarProperty), scrollbarValue);
});

await test('every theme states its appearance as the colour scheme', () => {
  // The browser draws the scrollbar of every region that scrolls from this
  // one property. A dark palette with no colour scheme takes the light
  // scrollbar of the browser, which is what a person saw before this rule.
  for (const theme of themes) {
    const properties = new Map<string, string>();
    applyTheme(
      {
        setAttribute: () => undefined,
        setProperty: (key, value) => properties.set(key, value),
      },
      theme,
    );
    assert.equal(
      properties.get(colourSchemeProperty),
      theme.appearance,
      theme.id,
    );
  }
});

await test('overlay surfaces retain text and icon contrast in every palette', () => {
  for (const family of themeFamilies) {
    for (const theme of Object.values(family.variants)) {
      if (!theme) continue;
      const overlay = derivedValue(theme.tokens, 'surfaceOverlay');
      for (const colour of [theme.tokens.textStrong, theme.tokens.textMuted]) {
        assert.ok(
          contrastRatio(colour, derivedValue(theme.tokens, 'cardRaised')) >=
            4.5,
        );
        assert.ok(
          contrastRatio(colour, overlay) >= 4.5,
          `${theme.id}: overlay contrast`,
        );
      }
      assert.ok(parseHexColor(derivedValue(theme.tokens, 'borderOverlay')));
    }
  }
  assert.equal(
    derivedValue(defaultThemeFor('dark').tokens, 'surfaceOverlay'),
    '#2a2a2a',
  );
  assert.equal(
    derivedValue(defaultThemeFor('dark').tokens, 'borderOverlay'),
    '#3a3a39',
  );
  assert.equal(
    derivedValue(defaultThemeFor('light').tokens, 'surfaceOverlay'),
    '#ffffff',
  );
});

await test('hovered overlay rows keep strong text readable in every palette', () => {
  for (const family of themeFamilies)
    for (const theme of Object.values(family.variants)) {
      if (!theme) continue;
      assert.ok(
        contrastRatio(
          theme.tokens.textStrong,
          derivedValue(theme.tokens, 'overlayHover'),
        ) >= 4.5,
        `${theme.id}: strong text on hovered overlay row`,
      );
    }
});

await test('selected overlay rows keep strong text readable in every palette', () => {
  for (const family of themeFamilies)
    for (const theme of Object.values(family.variants)) {
      if (!theme) continue;
      assert.ok(
        contrastRatio(
          theme.tokens.textStrong,
          derivedValue(theme.tokens, 'overlaySelected'),
        ) >= 4.5,
        `${theme.id}: strong text on selected overlay row`,
      );
    }
});

await test('overlay and raised-card row text meets AA in every palette', () => {
  const tones = {
    muted: 'textMuted',
    accent: 'accentText',
    success: 'successText',
    danger: 'dangerText',
  } as const;
  for (const theme of themes) {
    const properties = new Map(themeProperties(theme));
    for (const surface of [
      'overlayHover',
      'overlaySelected',
      'cardRaisedHover',
      'cardRaisedSelected',
    ] as const) {
      const fill = derivedValue(theme.tokens, surface);
      const primary = contrastRatio(theme.tokens.textStrong, fill);
      for (const [tone, token] of Object.entries(tones)) {
        const name = `${derivedPropertyName(surface)}-text-${tone}`;
        const colour = properties.get(name);
        const state = `${theme.id} ${name}`;
        assert.ok(colour, state);
        const ratio = contrastRatio(colour, fill);
        assert.ok(ratio >= 4.5, `${state} ${ratio}`);
        if (tone === 'muted') assert.ok(ratio < primary, state);
        if (contrastRatio(theme.tokens[token], fill) >= 4.5)
          assert.equal(colour, theme.tokens[token], state);
      }
    }
  }
});

await test('the priority P2 is readable on each surface of a task, in every palette', () => {
  for (const theme of themes) {
    const { tokens } = theme;
    const colour = new Map(themeProperties(theme)).get(priorityProperty) ?? '';
    for (const fill of [
      ...textSurfaceNames.map((name) => tokens[name]),
      derivedValue(tokens, 'cardRaised'),
      derivedValue(tokens, 'cardRaisedHover'),
    ])
      assert.ok(
        contrastRatio(colour, fill) >= textMinimum(tokens),
        `${theme.id} ${colour} on ${fill}`,
      );
    // It stays apart from the text beside it, also with the hue of its theme.
    assert.notEqual(colour, tokens.textStrong, theme.id);
  }
  for (const [appearance, orange] of [
    ['light', '#9c4a14'],
    ['dark', '#e8a06a'],
  ] as const)
    assert.equal(priorityText(defaultThemeFor(appearance)), orange);
});

await test('overlay and raised-card state fills have at least 1.2 contrast in every palette', () => {
  for (const family of themeFamilies)
    for (const theme of Object.values(family.variants)) {
      if (!theme) continue;
      for (const [surface, states] of [
        ['surfaceOverlay', ['overlayHover', 'overlaySelected']],
        ['cardRaised', ['cardRaisedHover', 'cardRaisedSelected']],
      ] as const)
        for (const state of states) {
          assert.ok(
            contrastRatio(
              derivedValue(theme.tokens, surface),
              derivedValue(theme.tokens, state),
            ) >= 1.2,
            `${theme.id}: ${state}`,
          );
        }
    }
});

await test('raised cards keep a visible fill or edge against page and panel', () => {
  for (const theme of themes)
    for (const background of [theme.tokens.background, theme.tokens.surface]) {
      assert.ok(
        Math.max(
          contrastRatio(background, derivedValue(theme.tokens, 'cardRaised')),
          contrastRatio(background, theme.tokens.borderSubtle),
        ) >= 1.1,
        theme.id,
      );
    }
});
