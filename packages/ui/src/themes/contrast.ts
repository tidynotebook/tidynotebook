/**
 * The High contrast theme family.
 *
 * Data only. Every text and every code colour meets 7 to 1 on every surface,
 * where the other families meet 4.5. A divider meets 3 to 1 on the page and on
 * the sidebar. On selected text, code meets 4.5. `theme.test.ts` holds this
 * family to all three.
 */
import type { Theme, ThemeFamily, ThemeSource } from '../theme.ts';

const source: ThemeSource = {
  project: 'Tidy Notebook',
  url: 'https://github.com/tidynotebook/tidynotebook',
  licence: 'AGPL-3.0-only',
};

const variants: readonly Theme[] = [
  {
    id: 'contrast-light',
    family: 'contrast',
    name: 'High Contrast Light',
    appearance: 'light',
    source,
    tokens: {
      background: '#ffffff',
      surface: '#f7f7f7',
      surfaceCard: '#ffffff',
      surfaceHover: '#ededed',
      surfaceActive: '#dedede',
      text: '#000000',
      textStrong: '#000000',
      textMuted: '#333333',
      accentText: '#003087',
      accentFill: '#1f1f1f',
      accentOnFill: '#ffffff',
      successText: '#00471a',
      dangerText: '#7d0012',
      dangerFill: '#8a0014',
      onDanger: '#ffffff',
      border: '#000000',
      borderSubtle: '#8a8a8a',
      focus: '#1558d6',
      scrim: '#000000',
    },
    syntax: {
      keyword: '#5b1a9e',
      string: '#00471a',
      comment: '#404040',
      number: '#6b3200',
      tag: '#7d0012',
      attribute: '#5e3800',
      heading: '#003087',
      link: '#00465c',
      punctuation: '#333333',
    },
  },
  {
    id: 'contrast-dark',
    family: 'contrast',
    name: 'High Contrast Dark',
    appearance: 'dark',
    source,
    tokens: {
      background: '#050505',
      surface: '#0e0e0e',
      surfaceCard: '#141414',
      surfaceHover: '#222222',
      surfaceActive: '#303030',
      text: '#ffffff',
      textStrong: '#ffffff',
      textMuted: '#d6d6d6',
      accentText: '#9ecbff',
      accentFill: '#ebebeb',
      accentOnFill: '#000000',
      successText: '#84e29a',
      dangerText: '#ffb0b0',
      dangerFill: '#ffb0b0',
      onDanger: '#000000',
      border: '#ffffff',
      borderSubtle: '#6e6e6e',
      focus: '#4f96f0',
      scrim: '#000000',
    },
    syntax: {
      keyword: '#d9b8ff',
      string: '#84e29a',
      comment: '#c4c4c4',
      number: '#ffc18a',
      tag: '#ffb0b0',
      attribute: '#ffd479',
      heading: '#9ecbff',
      link: '#8fe3f5',
      punctuation: '#d6d6d6',
    },
  },
];

/** High contrast, for a person who needs more than the minimum. */
export const contrast: ThemeFamily = {
  id: 'contrast',
  name: 'High contrast',
  source,
  variants,
};
