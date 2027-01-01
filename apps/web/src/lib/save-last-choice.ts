/**
 * Saves the choice of a person. When the choice changes during a save, the new
 * one is saved after it. A save that fails ends this.
 */
export async function saveLastChoice<Choice>(
  choice: () => Choice,
  save: (choice: Choice) => Promise<boolean>,
): Promise<void> {
  let saved: Choice;
  do {
    saved = choice();
    if (!(await save(saved))) return;
  } while (saved !== choice());
}
