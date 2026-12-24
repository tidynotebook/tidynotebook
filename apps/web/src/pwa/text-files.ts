/** The text files that become notes, by media type. */
export const textFileTypes = {
  'text/markdown': ['.md', '.markdown'],
  'text/plain': ['.txt'],
} as const;

const textFileEndings: readonly string[] = Object.values(textFileTypes).flat();

/** Whether a file holds the text of a note, from its name or its type. */
export function isTextFile(file: {
  readonly name: string;
  readonly type: string;
}): boolean {
  const name = file.name.toLowerCase();
  return (
    textFileEndings.some((ending) => name.endsWith(ending)) ||
    Object.hasOwn(textFileTypes, file.type.split(';')[0] ?? '')
  );
}
