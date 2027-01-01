/**
 * Paints the chosen theme over the first paint.
 *
 * The script of `index.html` holds every palette of the registry and paints
 * before this module loads, so the registry and the reader of a theme file
 * stay out of the first screen.
 */
import type { ImportedTheme } from '@tidynotebook/api-client';
import {
  applyThemeToDocument,
  themeOfFamily,
  type Appearance,
} from '@tidynotebook/ui';
import {
  importedPaletteStorageKey,
  inlineImportedFamily,
  keptImportedFamily,
  paintKeptAccent,
} from '../lib/first-paint.ts';
import {
  chooseableFamilies,
  familyAmong,
  importedFamilies,
  isImportedFamilyId,
} from '../lib/imported-themes.ts';
import { readStored } from './stored-value.ts';

/** What the page paints. `themes` is `null` until the account answers. */
export type ThemeChoice = {
  readonly themes: readonly ImportedTheme[] | null;
  readonly familyId: string;
  readonly appearance: Appearance;
};

/** Paints one choice, and answers the family that the page shows. */
export type ThemePainter = (choice: ThemeChoice) => string;

/** Creates the painter of this page. */
export function createThemePainter(): ThemePainter {
  return ({ themes, familyId: wanted, appearance }) => {
    // Until the account answers, the imported theme that this device chose
    // stands in for the themes of the account, so the page keeps the palette
    // of the first paint. A sign-out removes it, so each paint looks again.
    const kept = keptImportedFamily(
      readStored(importedPaletteStorageKey),
      wanted,
    );
    const imported =
      themes === null
        ? kept === null
          ? []
          : [kept]
        : importedFamilies(themes);
    const family = familyAmong(chooseableFamilies(imported), wanted);
    const theme = themeOfFamily(family, appearance);
    applyThemeToDocument(theme);
    // The script of the first paint reads the chosen imported theme from this
    // device, because the account arrives after it.
    try {
      paintKeptAccent(
        window.localStorage.getItem('notesapp.display'),
        theme.id,
      );
      if (!isImportedFamilyId(family.id))
        window.localStorage.removeItem(importedPaletteStorageKey);
      // The kept theme is there already, and a sign-out in another tab can
      // remove it at this moment.
      else if (themes !== null)
        window.localStorage.setItem(
          importedPaletteStorageKey,
          inlineImportedFamily(family),
        );
    } catch {
      // The palette still applies. Only the next first paint differs.
    }
    return family.id;
  };
}
