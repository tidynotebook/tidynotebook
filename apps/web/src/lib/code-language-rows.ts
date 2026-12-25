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
    { id: 'plain', label: 'Plain text', name: null, selected: chosen.plain },
    ...byLabel.map(({ name, label }) => ({
      id: name,
      label,
      name,
      selected: name === chosen.current,
    })),
  ];
}
