/**
 * The names of the settings that a process reads from its environment.
 *
 * Every setting has the `TIDYNOTEBOOK_` prefix. Installations that were set up
 * before the rename set the same settings with the `NOTESAPP_` prefix, so an
 * old name stays an alias of its new name: the old value is used only when
 * the new name is not set.
 */
export const environmentPrefix = 'TIDYNOTEBOOK_';
export const legacyEnvironmentPrefix = 'NOTESAPP_';

/**
 * Gives each new name the value of its old name when the new name is not set,
 * and returns the old names that are set, in order. The values are never
 * read for any other purpose, so a caller can print the result.
 */
export function adoptLegacyEnvironmentNames(
  environment: Record<string, string | undefined>,
): readonly string[] {
  const legacyNames = Object.keys(environment)
    .filter(
      (name) =>
        name.startsWith(legacyEnvironmentPrefix) &&
        environment[name] !== undefined,
    )
    .sort();
  for (const legacyName of legacyNames) {
    const name =
      environmentPrefix + legacyName.slice(legacyEnvironmentPrefix.length);
    if (environment[name] === undefined)
      environment[name] = environment[legacyName];
  }
  return legacyNames;
}

/** The warning line for the old names that a process found, or `null`. */
export function legacyEnvironmentWarning(
  legacyNames: readonly string[],
): string | null {
  if (legacyNames.length === 0) return null;
  return `Tidy Notebook: these settings use the old NOTESAPP_ prefix: ${legacyNames.join(', ')}. They still work, but rename each one to its TIDYNOTEBOOK_ name. When both names are set, the TIDYNOTEBOOK_ name is used.\n`;
}

/**
 * Adopts the old names at the start of a process and writes the warning, if
 * any, with `write`.
 */
export function adoptLegacyEnvironment(
  environment: Record<string, string | undefined>,
  write: (line: string) => void,
): void {
  const warning = legacyEnvironmentWarning(
    adoptLegacyEnvironmentNames(environment),
  );
  if (warning !== null) write(warning);
}
