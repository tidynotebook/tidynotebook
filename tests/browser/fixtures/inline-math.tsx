import { createRoot } from 'react-dom/client';
import { createEditor } from '@tidynotebook/editor';
import { renderMath } from '@tidynotebook/markdown';
import { openLocalStore } from '@tidynotebook/storage-browser';
import { applyThemeToDocument, defaultThemeFor } from '@tidynotebook/ui';
import TemplatePreview from '../../../apps/web/src/features/templates/template-preview.tsx';
import {
  linkedFormulaLine,
  nextLinkPath,
  shortFormulaLine,
} from '../inline-math-cases.ts';

const preview = document.getElementById('preview');
const editor = document.getElementById('editor');
if (!preview || !editor) throw Error('Missing inline math fixture.');

applyThemeToDocument(defaultThemeFor('light'));
const wide = String.raw`Formula $\text{${'WideFormula'.repeat(5)}}$ after.`;
const store = await openLocalStore(location.origin, {
  databaseName: 'inline-math-fixture',
});
createRoot(preview).render(
  <TemplatePreview
    store={store}
    accountId="browser-test"
    workspaceId="browser-test"
    path="Template.md"
    label="Template preview"
    text={[
      shortFormulaLine,
      linkedFormulaLine,
      `[Next link](${nextLinkPath})`,
      wide,
    ].join('\n\n')}
    highlights={[]}
    expandOnPhone
  />,
);
createEditor(editor, `# Editor\n\n${shortFormulaLine}\n\n${wide}`, () => {}, {
  theme: 'light',
  rich: { renderMath },
});
