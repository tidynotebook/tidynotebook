/**
 * The themes that an account imported, as families a person can choose.
 *
 * The account answers its themes with its settings. The server checks the
 * shape of each colour but not its contrast, so every stored theme goes
 * through the one reader of the theme file, `readThemeFile` of
 * `@tidynotebook/ui`, and a theme that it refuses is neither offered nor painted.
 * A family of an imported theme is `custom-` and the identifier of the
 * theme, so it never meets a family of the registry.
 */
import type { ImportedTheme, ThemeImportInput } from '@tidynotebook/api-client';
import {
  defaultThemeFamilyId,
  importedFamilyPrefix,
  importedThemeFamily,
  readThemeFile,
  themeFamilies,
  themeNameMaximumLength,
  themeOfFamily,
  type Appearance,
  type Theme,
  type ThemeFamily,
  type ThemeFileData,
} from '@tidynotebook/ui';

/** The family identifier of one imported theme. */
export function importedFamilyId(themeId: string): string {
  return `${importedFamilyPrefix}${themeId}`;
}

/** The identifier of the imported theme that one family names. */
export function importedThemeIdOf(familyId: string): string {
  return familyId.slice(importedFamilyPrefix.length);
}

/** Whether a family identifier names an imported theme. */
export function isImportedFamilyId(familyId: string): boolean {
  return familyId.startsWith(importedFamilyPrefix);
}

/** Reads one stored theme through the one reader of a theme file. */
function readStored(theme: {
  readonly name: unknown;
  readonly light?: unknown;
  readonly dark?: unknown;
}): ThemeFileData | null {
  const read = readThemeFile(
    JSON.stringify({ name: theme.name, light: theme.light, dark: theme.dark }),
  );
  return read.ok ? read.theme : null;
}

/**
 * The families of the imported themes that meet every rule of a palette, in
 * the order of the account.
 */
export function importedFamilies(
  themes: readonly ImportedTheme[],
): readonly ThemeFamily[] {
  return themes.flatMap((theme) => {
    const data = readStored(theme);
    return data === null
      ? []
      : [importedThemeFamily(importedFamilyId(theme.themeId), data)];
  });
}

/** Every family that a person can choose: the registry, then the imported. */
export function chooseableFamilies(
  imported: readonly ThemeFamily[],
): readonly ThemeFamily[] {
  return [...themeFamilies, ...imported];
}

/**
 * The family of one identifier among the chooseable ones.
 *
 * An identifier that names no family, such as a theme that was deleted on
 * another device, answers the default family, so the page always paints.
 */
export function familyAmong(
  families: readonly ThemeFamily[],
  familyId: string,
): ThemeFamily {
  const found =
    families.find((family) => family.id === familyId) ??
    families.find((family) => family.id === defaultThemeFamilyId) ??
    themeFamilies[0];
  if (found === undefined) throw new Error('The theme registry is empty.');
  return found;
}

/** The family that an account shows for an identifier. */
export function accountFamily(
  themes: readonly ImportedTheme[],
  familyId: string,
): ThemeFamily {
  return familyAmong(chooseableFamilies(importedFamilies(themes)), familyId);
}

/** The theme to paint for a family identifier and an appearance. */
export function themeAmong(
  families: readonly ThemeFamily[],
  familyId: string,
  appearance: Appearance,
): Theme {
  return themeOfFamily(familyAmong(families, familyId), appearance);
}

/** The name for a new theme: a number follows a name that a theme has. */
export function freeThemeName(
  name: string,
  families: readonly ThemeFamily[],
): string {
  const taken = new Set(families.map((family) => family.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  const start = name.replace(/ \d+$/, '');
  const base = taken.has(start.toLowerCase()) ? start : name;
  for (let number = 2; ; number += 1) {
    const end = ` ${number}`;
    const free = `${Array.from(base)
      .slice(0, themeNameMaximumLength - end.length)
      .join('')
      .trimEnd()}${end}`;
    if (!taken.has(free.toLowerCase())) return free;
  }
}

/** The body of the import of one checked theme file. */
export function themeImportBody(data: ThemeFileData): ThemeImportInput {
  return {
    name: data.name,
    ...(data.light === undefined ? {} : { light: data.light }),
    ...(data.dark === undefined ? {} : { dark: data.dark }),
  };
}
