/** The appearance choice as the account menu and the palette show it. */
import type { AppearanceChoice } from '@tidynotebook/ui';
import type { ActionIconName } from './palette-items.ts';

const order = ['system', 'light', 'dark'] as const;

export function nextThemeChoice(choice: AppearanceChoice): AppearanceChoice {
  return order[(order.indexOf(choice) + 1) % order.length] ?? 'system';
}

/** The name and the glyph of each choice, so both places read as one. */
export const themeChoices: Readonly<
  Record<
    AppearanceChoice,
    { readonly name: string; readonly icon: ActionIconName }
  >
> = {
  system: { name: 'System', icon: 'theme-system' },
  light: { name: 'Light', icon: 'theme-light' },
  dark: { name: 'Dark', icon: 'theme-dark' },
};
