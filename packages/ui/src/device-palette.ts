import {
  defaultThemeFor,
  themeProperties,
  type Theme,
} from './themes/index.ts';

/** The declarations of one variant, with its colour scheme. */
function paletteDeclarations(theme: Theme): string {
  return [
    `color-scheme: ${theme.appearance};`,
    ...themeProperties(theme).map(([name, value]) => `${name}: ${value};`),
  ]
    .map((line) => `  ${line}`)
    .join('\n');
}

/**
 * The palette of a document that holds no script, as stylesheet rules.
 *
 * The page cannot read the preference of the device in a script (record
 * 0031), so the stylesheet states the Default dark palette and, under the
 * light preference, the Default light palette. Both come from the registry,
 * so the page holds no colour value of its own. A build appends this text to
 * its stylesheet. `root` is the selector of a root that no script paints.
 */
export function devicePaletteCss(root: string): string {
  return `${root} {
${paletteDeclarations(defaultThemeFor('dark'))}
}
@media (prefers-color-scheme: light) {
  ${root} {
${paletteDeclarations(defaultThemeFor('light'))
  .split('\n')
  .map((line) => `  ${line}`)
  .join('\n')}
  }
}
`;
}
