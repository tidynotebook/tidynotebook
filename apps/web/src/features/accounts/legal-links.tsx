import { Checkbox, FieldNote, Inline, Inset, Stack } from '@tidynotebook/ui';
/**
 * The links to the terms and the privacy notice of the installation, and the
 * one read of them that a screen makes.
 *
 * Sign in, the consent step and Settings show the two links on a line of
 * their own. The sign-up form and the invitation form put them in the
 * sentence of the consent box. Every screen reads them from this module, so
 * each names the documents with the same words in the same order.
 */
import { type ReactNode } from 'react';
import { type LegalDocuments } from '@tidynotebook/api-client';
import { consentParts, legalLinks } from '../../lib/legal.ts';

/** The class of a link to a document. */
const linkClassName = 'text-accent underline';

/**
 * The links to the terms and the privacy notice.
 *
 * Each opens in a new tab, so a form that a person fills in keeps its values.
 */
export function LegalLinks({
  documents,
  className,
}: {
  readonly documents: LegalDocuments;
  readonly className?: string;
}): ReactNode {
  return (
    <Inline as="p" gap={2} wrap className={`text-body ${className ?? ''}`}>
      {legalLinks(documents).map((link) => (
        <a
          key={link.label}
          className={linkClassName}
          href={link.href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {link.label}
        </a>
      ))}
    </Inline>
  );
}

/**
 * The words of the consent box, with a link to each document in them.
 *
 * Each link opens in a new tab, and a click on it does not change the box.
 */
function ConsentLabel({
  documents,
}: {
  readonly documents: LegalDocuments;
}): ReactNode {
  return (
    <>
      {consentParts(documents).map((part) =>
        part.kind === 'text' ? (
          part.text
        ) : (
          <a
            key={part.text}
            className={linkClassName}
            href={part.href}
            target="_blank"
            rel="noopener noreferrer"
          >
            {part.text}
          </a>
        ),
      )}
    </>
  );
}

/** The box that accepts the documents, with the line of its error. */
export function ConsentBox({
  id,
  documents,
  checked,
  error,
  onChange,
}: {
  readonly id: string;
  readonly documents: LegalDocuments;
  readonly checked: boolean;
  readonly error: string;
  readonly onChange: (checked: boolean) => void;
}): ReactNode {
  return (
    <Inset as="div">
      <Stack gap={2}>
        <Checkbox
          id={id}
          label={<ConsentLabel documents={documents} />}
          checked={checked}
          onChange={onChange}
          invalid={error !== ''}
          describedBy={error === '' ? undefined : `${id}-error`}
        />
        <FieldNote id={id} canFail error={error} />
      </Stack>
    </Inset>
  );
}
