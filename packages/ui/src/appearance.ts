/**
 * The appearance choice and the start values of the theme.
 *
 * The first screen reads these. They hold no palette, so the registry of the
 * themes can load after the first paint.
 */

/** The stored appearance choice of an account. Matches the API type. */
export type AppearanceChoice = 'system' | 'light' | 'dark';

/** The appearance that is actually rendered. */
export type Appearance = 'light' | 'dark';

/** The local settings key of the appearance choice. */
export const appearanceStorageKey = 'notesapp.theme';

/** The local settings key of the theme family. */
export const themeFamilyStorageKey = 'notesapp.theme-family';

/**
 * Selects the appearance for a stored choice and the device preference.
 *
 * `system` follows the device: dark when `prefersDark` is true, light
 * otherwise. An explicit choice always wins over the device preference.
 */
export function resolveAppearance(
  choice: AppearanceChoice,
  prefersDark: boolean,
): Appearance {
  if (choice === 'light') return 'light';
  if (choice === 'dark') return 'dark';
  return prefersDark ? 'dark' : 'light';
}

/**
 * Reads an appearance choice from an untrusted stored value.
 *
 * Anything that is not one of the three known choices falls back to
 * `system`, so a corrupt setting cannot break rendering.
 */
export function parseAppearanceChoice(value: unknown): AppearanceChoice {
  if (value === 'light' || value === 'dark' || value === 'system') return value;
  return 'system';
}

/**
 * The family a new installation starts with.
 *
 * Default states no taste, so a person who has not chosen meets a neutral
 * surface.
 */
export const defaultThemeFamilyId = 'default';

/** The prefix of the family identifier of an imported theme. */
export const importedFamilyPrefix = 'custom-';
