/** The languages that the opening fence of a code block can name. */
import { useCallback, type ReactNode } from 'react';
import {
  codeLanguageLabel,
  setCodeLanguage,
  type CodeLanguageRequest,
  type EditorView,
} from '@tidynotebook/editor';
import { AnchoredMenu } from '@tidynotebook/ui';
import { codeLanguageRows } from '../../lib/code-language-rows.ts';

const search = {
  label: 'Search languages',
  empty: (query: string) => `No language matches “${query}”.`,
};

export function CodeLanguageMenu({
  request,
  view,
  onClose,
}: {
  readonly request: CodeLanguageRequest;
  /** The editor of the open note, which holds the block. */
  readonly view: () => EditorView | null;
  readonly onClose: () => void;
}): ReactNode {
  const close = useCallback(
    (restoreFocus: boolean): void => {
      onClose();
      request.onClose();
      if (restoreFocus) view()?.focus();
    },
    [onClose, request, view],
  );
  return (
    <AnchoredMenu
      label={codeLanguageLabel}
      search={search}
      items={codeLanguageRows(request).map(({ name, ...row }) => ({
        ...row,
        onSelect: () => {
          const editor = view();
          const pos = request.pos();
          if (editor !== null && pos !== null)
            setCodeLanguage(editor, pos, name);
        },
      }))}
      anchor={request.anchor}
      align="end"
      onClose={close}
    />
  );
}
