import { codeLanguages } from '@tidynotebook/markdown';

const byLabel = [...codeLanguages].sort((a, b) =>
  a.label.localeCompare(b.label, 'en'),
);

/** The rows of the language menu: plain text, then each language by its name. */
export function codeLanguageRows(chosen: {
  readonly current: string | null;
  readonly plain: boolean;
}) {
  return [
    {
      id: 'plain',
      label: 'Plain text',
      name: null,
      keywords: ['text', 'txt'],
      selected: chosen.plain,
    },
    ...byLabel.map(({ name, label, aliases, extensions }) => ({
      id: name,
      label,
      name,
      keywords: [name, ...aliases, ...extensions],
      selected: name === chosen.current,
    })),
  ];
}
