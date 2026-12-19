import { type LegalDocuments, getSetupStatus } from '@tidynotebook/api-client';
import { useState, useEffect } from 'react';

/**
 * The terms and the privacy notice of the installation, or `null` while they
 * load and when the installation names none (record 0120).
 */
export function useLegalDocuments(
  supplied?: LegalDocuments | null,
): LegalDocuments | null {
  const [documents, setDocuments] = useState<LegalDocuments | null>(null);
  useEffect(() => {
    if (supplied !== undefined) return;
    let cancelled = false;
    void getSetupStatus().then((result) => {
      if (!cancelled) setDocuments(result.data?.legalDocuments ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [supplied]);
  return supplied === undefined ? documents : supplied;
}
