import {
  IdentityMark,
  Viewport,
  Inline,
  Inset,
  Stack,
  AppMarkIcon,
  PublicFooter,
  installationFooterColumns,
  Card,
} from '@tidynotebook/ui';
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import type { LegalDocuments } from '@tidynotebook/api-client';

import { productName } from '@tidynotebook/core';
import { footerSignInAddress } from '../../lib/oauth-consent.ts';
import { holdFrameTop } from '../../lib/hold-frame-top.ts';
import { useLegalDocuments } from './use-legal-documents.ts';
/**
 * The frame of a screen before a session: the wordmark over one raised panel
 * on the chrome plane. Sign in, first-run setup, the acceptance of an
 * invitation and the reset of a password use it. The public footer sits outside
 * the panel and uses the installation legal URLs.
 */
export function AuthFrame({
  documents: suppliedDocuments,
  title,
  description,
  children,
  footer,
  showSignInLink = true,
  followsForm = false,
}: {
  readonly title: string;
  readonly description?: ReactNode;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
  readonly documents?: LegalDocuments | null;
  readonly showSignInLink?: boolean;
  /**
   * The screen takes the place of a form in the same page. Its heading takes
   * the focus that the form had, so a screen reader reads the result.
   */
  readonly followsForm?: boolean;
}): ReactNode {
  const documents = useLegalDocuments(suppliedDocuments);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (followsForm) heading.current?.focus();
  }, [followsForm]);
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (frame.current) return holdFrameTop(frame.current);
  }, []);
  const signIn = footerSignInAddress(useLocation().search);
  const columns = installationFooterColumns(
    documents
      ? [
          { label: 'Terms', href: documents.terms.url },
          { label: 'Privacy', href: documents.privacy.url },
        ]
      : [],
    { signIn: showSignInLink ? signIn : null },
  );
  return (
    <Viewport
      as="div"
      ref={frame}
      gap={6}
      padX={{ fine: 6, coarse: 4 }}
      padY={{ fine: 6, coarse: 12 }}
      align="center"
      className="fine:justify-center coarse:justify-start bg-surface"
    >
      <Inline
        gap={3}
        align="center"
        as="div"
        className="text-title-header text-strong"
      >
        <IdentityMark size="brand">
          <AppMarkIcon />
        </IdentityMark>
        <span>{productName}</span>
      </Inline>
      <Card as="main" className="w-full max-w-sm">
        <Stack pad={{ fine: 6, coarse: 4 }} gap={{ fine: 6, coarse: 4 }}>
          <Stack gap={1}>
            <Inset
              as="h1"
              ref={heading}
              tabIndex={followsForm ? -1 : undefined}
              className="text-title-page tracking-heading text-strong outline-none"
            >
              {title}
            </Inset>
            {description === undefined ? null : (
              <p className="text-secondary text-muted wrap-anywhere">
                {description}
              </p>
            )}
          </Stack>
          {children}
        </Stack>
      </Card>
      {footer === undefined || footer === null ? null : (
        <Inset as="div" className="w-full max-w-sm">
          {footer}
        </Inset>
      )}
      {/* The links are centred, so a late link would move the others. */}
      <div
        className={`w-full max-w-5xl narrow-coarse:max-w-sm ${documents === undefined ? 'invisible' : ''}`}
      >
        <PublicFooter home="/" columns={columns} compactOnPhone />
      </div>
    </Viewport>
  );
}
