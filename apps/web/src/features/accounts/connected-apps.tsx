import {
  Inline,
  Stack,
  Button,
  DialogBody,
  DialogFooter,
  ListRow,
  LoadingState,
  Notice,
  focusOutline,
} from '@tidynotebook/ui';

import { SettingsDialog } from './settings-dialog.tsx';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  listConnectedApps,
  revokeConnectedApp,
  type ConnectedApp,
} from '@tidynotebook/api-client';

import { problemMessage } from '../../app/problem-message.ts';
import {
  connectedAppFacts,
  connectedAppIdentity,
  connectedAppName,
  connectedAppRevokeText,
  connectedAppFocusOrder,
} from '../../lib/connected-apps.ts';
import { problemCode } from '../../lib/problem-text.ts';
import { sectionOf, settingsSections } from '../../lib/page-sections.ts';
import { useNow } from '../../shell/now.ts';
import {
  SettingMessage,
  SettingRow,
  SettingsSection,
} from './settings-section.tsx';
import { usePhoneSettings } from './use-phone-settings.ts';

export function ConnectedAppSettings(): ReactNode {
  const phone = usePhoneSettings();
  const navigate = useNavigate();
  const { workspaceId = '' } = useParams();
  const [apps, setApps] = useState<readonly ConnectedApp[] | null>(null);
  const [error, setError] = useState('');
  const [load, setLoad] = useState(0);
  const [revoking, setRevoking] = useState<ConnectedApp | null>(null);
  const revokeButtons = useRef(new Map<string, HTMLButtonElement>());
  const content = useRef<HTMLDivElement | null>(null);
  const now = useNow();
  useEffect(() => {
    let cancelled = false;
    setError('');
    void listConnectedApps()
      .then((result) => {
        if (cancelled) return;
        if (result.data === undefined) setError(problemMessage(result.error));
        else setApps(result.data.apps);
      })
      .catch(() => {
        if (!cancelled)
          setError('The connected apps could not be read. Try again.');
      });
    return () => {
      cancelled = true;
    };
  }, [load]);
  return (
    <SettingsSection
      section={sectionOf(settingsSections, 'connected-apps')}
      description="These apps have the access that you allow. Revoke ends an app's access at once."
    >
      <div
        ref={content}
        tabIndex={-1}
        aria-label="Connected apps"
        className={focusOutline}
      >
        {error === '' ? null : <Notice tone="problem" message={error} />}
        {apps === null ? (
          error === '' ? (
            <LoadingState label="Loading connected apps" />
          ) : (
            <SettingRow label={null}>
              <Button variant="secondary" onClick={() => setLoad(load + 1)}>
                Try again
              </Button>
            </SettingRow>
          )
        ) : apps.length === 0 ? (
          <SettingMessage>
            No connected apps. Connect an app from its settings.
          </SettingMessage>
        ) : (
          <Stack gap={0} pad={0} as="ul">
            {apps.map((app) => (
              <ListRow
                key={app.grantId}
                label={`Name claimed by app: ${connectedAppName(app)}`}
                help={
                  phone ? (
                    `${connectedAppIdentity(app)} · ${connectedAppFacts(app, now)}`
                  ) : (
                    <>
                      <span className="block">{connectedAppIdentity(app)}</span>
                      <span className="block">
                        {connectedAppFacts(app, now)}
                      </span>
                    </>
                  )
                }
                control={
                  <Inline gap={2} align="center">
                    {app.scopes.includes('notes:write') ? (
                      <Button
                        variant="secondary"
                        label={`See the changes of ${connectedAppName(app)}`}
                        onClick={() => {
                          void navigate(
                            `/w/${workspaceId}/app-changes/${encodeURIComponent(app.grantId)}`,
                          );
                        }}
                      >
                        Changes
                      </Button>
                    ) : null}
                    <Button
                      variant="secondary"
                      tone="danger"
                      label={`Revoke ${connectedAppName(app)}`}
                      buttonRef={(button) => {
                        if (button === null)
                          revokeButtons.current.delete(app.grantId);
                        else revokeButtons.current.set(app.grantId, button);
                      }}
                      onClick={() => setRevoking(app)}
                    >
                      Revoke
                    </Button>
                  </Inline>
                }
              />
            ))}
          </Stack>
        )}
      </div>
      {revoking === null ? null : (
        <RevokeAppDialog
          app={revoking}
          onClose={() => setRevoking(null)}
          onRevoked={() => {
            setApps((held) =>
              (held ?? []).filter((app) => app.grantId !== revoking.grantId),
            );
            setRevoking(null);
          }}
          returnFocus={() => {
            for (const grantId of connectedAppFocusOrder(
              apps ?? [],
              revoking.grantId,
            )) {
              const button = revokeButtons.current.get(grantId);
              if (button !== undefined) {
                button.focus();
                return;
              }
            }
            content.current?.focus();
          }}
        />
      )}
    </SettingsSection>
  );
}

function RevokeAppDialog({
  app,
  onClose,
  onRevoked,
  returnFocus,
}: {
  readonly app: ConnectedApp;
  readonly onClose: () => void;
  readonly onRevoked: () => void;
  readonly returnFocus: () => void;
}): ReactNode {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  async function submit(): Promise<void> {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await revokeConnectedApp({
        path: { grantId: app.grantId },
      });
      if (
        result.data !== undefined ||
        problemCode(result.error) === 'not_found'
      )
        onRevoked();
      else setError(problemMessage(result.error));
    } catch {
      setError('The app could not be revoked. Try again.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <SettingsDialog
      open
      title="Revoke connected app?"
      titleId="revoke-connected-app-title"
      width="small"
      onClose={onClose}
      returnFocus={returnFocus}
    >
      <DialogBody>
        <p className="m-0 text-body text-strong">
          {connectedAppRevokeText(connectedAppName(app))}
        </p>
        {error === '' ? null : <Notice tone="problem" message={error} />}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="danger"
          disabled={busy}
          onClick={() => {
            void submit();
          }}
          busyText={busy ? 'Revoking access' : undefined}
        >
          Revoke access
        </Button>
      </DialogFooter>
    </SettingsDialog>
  );
}
