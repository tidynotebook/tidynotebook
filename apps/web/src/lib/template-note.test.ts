import assert from 'node:assert/strict';
import test from 'node:test';
import { newNoteTemplateText } from './new-note-draft.ts';
import {
  templatePreviewText,
  templatePreviewHighlights,
} from './template-note.ts';

await test('the preview fills the template with the typed name, date and time', () => {
  const instant = new Date(2026, 9, 27, 9, 41);
  const text = templatePreviewText(
    '# {{title}}\n\nOn {{date}} at {{time}}\n',
    ' Weekly review 2026-10-27 ',
    instant,
  );
  assert.equal(text, '# Weekly review 2026-10-27\n\nOn 2026-10-27 at 09:41\n');
  assert.doesNotMatch(text, /\{\{/);
  // Creation fills the same way from the path of the note.
  assert.equal(
    newNoteTemplateText(
      '# {{title}}\n\nOn {{date}} at {{time}}\n',
      'Projects/Weekly review 2026-10-27.md',
      instant,
    ),
    text,
  );
});

await test('preview marks cover known values and custom formats, without changing unknown placeholders', () => {
  assert.deepEqual(
    templatePreviewHighlights(
      '{{title}} {{date:YYYY}} {{time}} {{unknown}}',
      'Plan',
      new Date(2026, 9, 28, 9, 41),
    ),
    ['Plan', '2026', '09:41'],
  );
});
