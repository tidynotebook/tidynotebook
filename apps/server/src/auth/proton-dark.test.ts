import assert from 'node:assert/strict';
import test from 'node:test';
import { emailPalettes } from './email-template.ts';
import { emailExamples } from './fixtures/email-examples.ts';
import {
  contrast,
  protonColor,
  protonDeclarations,
  protonHsl,
  rgb,
} from './fixtures/proton-colors.ts';

await test('the model matches upstream cases 3, 4, 6, 7 and 8 with their original inputs', () => {
  assert.equal(protonHsl(20, 50, 70, 'foreground'), '#f2e1d9');
  assert.equal(protonHsl(20, 50, 30, 'foreground'), '#f2e1d9');
  assert.equal(protonHsl(20, 50, 93, 'background'), '#734026');
  assert.equal(protonHsl(0, 0, 100, 'background'), '#191927');
  assert.equal(protonColor('#fffffe', 'background'), '#16171d');
});

await test('the model agrees within one channel value with the owner sample, including the authored dark fill', () => {
  // Pixel values only. Never copy the inbox image or its live token into fixtures.
  for (const [input, sampled] of [
    ['#f7f7f5', '#16171c'],
    ['#ffffff', '#191926'],
    ['#f0efec', '#555145'],
    ['#ececea', '#16171c'],
  ] as const) {
    const actual = rgb(protonColor(input, 'background'));
    const expected = rgb(sampled);
    for (const channel of ['r', 'g', 'b'] as const)
      assert.ok(
        Math.abs(actual[channel] - expected[channel]) * 255 <= 1.00001,
        `${input}: ${channel}`,
      );
  }
});

await test('currentColor is skipped and unchanged inline fills create no override over dark CSS', () => {
  assert.equal(protonColor('currentColor', 'background'), 'currentColor');
  assert.deepEqual(
    protonDeclarations({
      'background-color': '#1a1917',
      'border-color': 'currentColor',
      color: '#ffffff',
    }),
    {},
  );
  assert.deepEqual(
    protonDeclarations({ 'background-color': '#ececea', color: '#141414' }),
    { 'background-color': '#16171d', color: '#ffffff' },
  );
});

await test('the action has a fixed border followed by currentColor', () => {
  for (const { name, message } of emailExamples) {
    if (name === 'test-message' || name === 'support') continue;
    assert.match(
      message.html,
      /class="button"[^>]*background-color:#1a1917;border:1px solid #1a1917;border-color:currentColor/,
      name,
    );
    assert.match(
      message.html,
      /\.button\{background-color:#ececea!important;border-color:currentColor!important/,
      name,
    );
  }
});

await test('the action boundary and label survive both Proton fill paths and full inversion', () => {
  const invert = (hex: string) =>
    '#' +
    Object.values(rgb(hex))
      .map((value) =>
        Math.round((1 - value) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  for (const fill of ['#1a1917', '#16171d']) {
    assert.ok(contrast('#ffffff', '#191927') >= 3, 'currentColor boundary');
    assert.ok(contrast('#ffffff', fill) >= 4.5, 'Proton label');
  }
  for (const palette of Object.values(emailPalettes)) {
    const card = invert(palette.background),
      fill = invert(palette.accentFill),
      text = invert(palette.accentOnFill);
    assert.ok(Math.max(contrast(text, card), contrast(fill, card)) >= 3);
    assert.ok(contrast(text, fill) >= 4.5);
  }
});

await test('authored dark and Outlook dark rules keep auto-links and buttons legible', () => {
  for (const { name, message } of emailExamples) {
    assert.match(message.html, /a,\.link\{color:#185ab1!important/, name);
    assert.match(message.html, /\.button\{color:#ffffff!important\}/, name);
    assert.match(
      message.html,
      /@media \(prefers-color-scheme:dark\)\{[\s\S]*?\.button\{[^}]*color:#141414!important/,
      name,
    );
    for (const hook of ['data-ogsc', 'data-ogsb']) {
      assert.ok(
        message.html.includes(
          `[${hook}] a,[${hook}] .link{color:#89b7fa!important}`,
        ),
        name,
      );
      assert.ok(
        message.html.includes(
          `[${hook}] .button{background-color:#ececea!important;border-color:currentColor!important;color:#141414!important}`,
        ),
        name,
      );
    }
  }
  assert.ok(contrast('#185ab1', emailPalettes.light.background) >= 4.5);
  assert.ok(contrast('#89b7fa', emailPalettes.dark.background) >= 4.5);
  assert.ok(contrast(protonColor('#185ab1', 'foreground'), '#191927') >= 4.5);
  // Proton uses this purple for some links that it creates itself.
  assert.ok(contrast('#8a6eff', '#191927') >= 4.5);
});

await test('secondary instructions keep text contrast on the page', () => {
  for (const { textMuted, background } of Object.values(emailPalettes)) {
    assert.ok(contrast(textMuted, background) >= 4.5);
    assert.ok(
      contrast(
        protonColor(textMuted, 'foreground'),
        protonColor(background, 'background'),
      ) >= 4.5,
    );
  }
  for (const { name, message } of emailExamples) {
    assert.match(
      message.html,
      /name="color-scheme" content="light dark"/,
      name,
    );
    assert.match(
      message.html,
      /name="supported-color-schemes" content="light dark"/,
      name,
    );
  }
});
