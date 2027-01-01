import { type LegalDocuments, getSetupStatus } from '@tidynotebook/api-client';
import { useState, useEffect } from 'react';
import { problemCode } from '../../lib/problem-text.ts';

/**
 * The terms and the privacy notice of the installation. It is `undefined`
 * while they load, and `null` when the installation names none, or gives no
 * answer in a short time.
 */
export function useLegalDocuments(
  supplied?: LegalDocuments | null,
): LegalDocuments | null | undefined {
  const [documents, setDocuments] = useState<LegalDocuments | null>();
  useEffect(() => {
    if (supplied !== undefined) return;
    let cancelled = false;
    const show = (answer: LegalDocuments | null = null) => {
      if (!cancelled) setDocuments(answer);
    };
    const late = setTimeout(show, 1000);
    void getSetupStatus()
      .then(
        (result) => show(result.data?.legalDocuments),
        () => show(),
      )
      .finally(() => clearTimeout(late));
    return () => {
      cancelled = true;
      clearTimeout(late);
    };
  }, [supplied]);
  return supplied === undefined ? documents : supplied;
}

/**
 * The consent of a registration form to the documents that it names.
 *
 * A new version can come while the person types. After the refusal the form
 * names the new documents and asks again, so it never sends a version that the
 * person had no way to open.
 */
export function useRegistrationConsent(shown: LegalDocuments | null): {
  readonly documents: LegalDocuments | null;
  readonly accepted: boolean;
  readonly setAccepted: (accepted: boolean) => void;
  /** Reads the documents again when the refusal is about them. */
  readonly renew: (refusal: unknown) => Promise<void>;
} {
  const [documents, setDocuments] = useState(shown);
  const [accepted, setAccepted] = useState(false);
  return {
    documents,
    accepted,
    setAccepted,
    renew: async (refusal) => {
      if (problemCode(refusal) !== 'consent_required') return;
      const status = await getSetupStatus();
      // The check box works during the read, and that check mark is for the
      // old documents.
      setAccepted(false);
      if (status.data !== undefined) setDocuments(status.data.legalDocuments);
    },
  };
}
