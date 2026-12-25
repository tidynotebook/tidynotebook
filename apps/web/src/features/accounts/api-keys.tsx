import {
  Form,
  ListRow,
  Inset,
  Stack,
  Inline,
  Button,
  DialogBody,
  DialogFooter,
  MetaFacts,
  LoadingState,
  Notice,
  PlusIcon,
  ReadOnlyField,
  SelectField,
  TextField,
  SectionAddAction,
  useValidationFocus,
} from '@tidynotebook/ui';

import { SettingsDialog } from './settings-dialog.tsx';
/** Personal API keys are account controls, shared by every API client. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  createApiKey,
  listApiKeys,
  revokeApiKey,
  type ApiKey,
  type ApiKeyCreated,
} from '@tidynotebook/api-client';
import { apiKeyNameProblem, maxApiKeys } from '@tidynotebook/core';

import { problemMessage } from '../../app/problem-message.ts';
import {
  apiKeyAccessChoices,
  apiKeyAccessHints,
  apiKeyExpiryChoices,
  apiKeyRevokeText,
  apiKeyRowFacts,
  type ApiKeyAccess,
} from '../../lib/api-keys.ts';
import { problemCode } from '../../lib/problem-text.ts';
import { sectionOf, settingsSections } from '../../lib/page-sections.ts';
import { useNow } from '../../shell/now.ts';
import {
  SettingMessage,
  SettingRow,
  SettingsSection,
} from './settings-section.tsx';
import { usePhoneSettings } from './use-phone-settings.ts';

export function ApiKeySettings(): ReactNode {
  const phone = usePhoneSettings();
  const [keys, setKeys] = useState<readonly ApiKey[] | null>(null);
  const [error, setError] = useState('');
  const [load, setLoad] = useState(0);
  const [creating, setCreating] = useState(false);
  const [newKey, setNewKey] = useState<ApiKeyCreated | null>(null);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const createButton = useRef<HTMLButtonElement | null>(null);
  const firstRevokeButton = useRef<HTMLButtonElement | null>(null);
  const returnFocus = (): void => {
    const target =
      createButton.current?.disabled === false
        ? createButton.current
        : firstRevokeButton.current;
    target?.focus();
  };
  const now = useNow();
  useEffect(() => {
    let cancelled = false;
    setError('');
    void listApiKeys()
      .then((result) => {
        if (cancelled) return;
        if (result.data === undefined) setError(problemMessage(result.error));
        else setKeys(result.data.keys);
      })
      .catch(() => {
        if (!cancelled) setError('The keys could not be read. Try again.');
      });
    return () => {
      cancelled = true;
    };
  }, [load]);
  return (
    <SettingsSection
      section={sectionOf(settingsSections, 'api-keys')}
      description="Let a program use your account and notes. Each key has your current access, or can only read. No key can change a read-only folder. Keep it as safe as your password."
      action={
        phone || keys === null ? undefined : (
          <Inline className="grow" justify="end">
            <SectionAddAction
              label="Create API key"
              buttonRef={createButton}
              disabled={keys.length >= maxApiKeys}
              onClick={() => setCreating(true)}
            >
              Create API key
            </SectionAddAction>
          </Inline>
        )
      }
    >
      {newKey === null ? null : (
        <CreatedKey
          key={newKey.key.keyId}
          created={newKey}
          onClose={() => {
            setNewKey(null);
            returnFocus();
          }}
        />
      )}
      {error === '' ? null : <Notice tone="problem" message={error} />}
      {keys === null ? (
        error === '' ? (
          <LoadingState label="Loading API keys" />
        ) : (
          <SettingRow label={null}>
            <Button variant="secondary" onClick={() => setLoad(load + 1)}>
              Try again
            </Button>
          </SettingRow>
        )
      ) : (
        <>
          {keys.length === 0 ? (
            <SettingMessage>No API keys yet.</SettingMessage>
          ) : (
            <Stack gap={0} pad={0} as="ul">
              {keys.map((key) => (
                <ListRow
                  key={key.keyId}
                  label={key.name}
                  help={
                    <MetaFacts as="span" facts={apiKeyRowFacts(key, now)} />
                  }
                  control={
                    <Button
                      variant="secondary"
                      tone="danger"
                      label={`Revoke ${key.name}`}
                      buttonRef={
                        key === keys[0] ? firstRevokeButton : undefined
                      }
                      onClick={() => setRevoking(key)}
                    >
                      Revoke
                    </Button>
                  }
                />
              ))}
            </Stack>
          )}
          {keys.length >= maxApiKeys ? (
            <SettingMessage>
              Your account has 25 API keys. Revoke a key before you create
              another.
            </SettingMessage>
          ) : null}
          {phone ? (
            <ListRow
              as="button"
              density="setting"
              buttonRef={createButton}
              aria-label="Create API key"
              className="text-left"
              labelTone="accent"
              label="Create API key"
              leading={<PlusIcon />}
              disabled={keys.length >= maxApiKeys}
              onClick={() => setCreating(true)}
            />
          ) : null}
        </>
      )}
      {creating ? (
        <CreateKeyDialog
          onClose={() => setCreating(false)}
          returnFocus={returnFocus}
          onCreated={(created) => {
            setKeys((held) => [created.key, ...(held ?? [])]);
            setNewKey(created);
            setCreating(false);
          }}
        />
      ) : null}
      {revoking === null ? null : (
        <RevokeKeyDialog
          apiKey={revoking}
          onClose={() => setRevoking(null)}
          onRevoked={() => {
            setKeys((held) =>
              (held ?? []).filter((key) => key.keyId !== revoking.keyId),
            );
            setRevoking(null);
          }}
          returnFocus={returnFocus}
        />
      )}
    </SettingsSection>
  );
}

function CreateKeyDialog({
  onClose,
  onCreated,
  returnFocus,
}: {
  readonly onClose: () => void;
  readonly onCreated: (created: ApiKeyCreated) => void;
  readonly returnFocus: () => void;
}): ReactNode {
  const [name, setName] = useState('');
  const [days, setDays] = useState('90');
  const [access, setAccess] = useState<ApiKeyAccess>('change');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const focusInvalid = useValidationFocus();
  const close = (): void => {
    if (!pending.current) onClose();
  };
  async function submit(form: HTMLFormElement): Promise<void> {
    if (pending.current) return;
    const problem = apiKeyNameProblem(name);
    if (problem !== null) {
      setError(problem);
      return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await createApiKey({
        body: {
          name,
          expiresInDays: Number(days),
          readOnly: access === 'read',
        },
      });
      if (result.data === undefined) {
        setError(problemMessage(result.error));
        focusInvalid(form);
      } else {
        onCreated(result.data);
      }
    } catch {
      setError('The key could not be created. Try again.');
      focusInvalid(form);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <SettingsDialog
      open
      title="Create API key"
      description="Connect a program to your account."
      titleId="create-api-key-title"
      width="small"
      onClose={close}
      returnFocus={returnFocus}
    >
      <Form
        regions

        className="flex overflow-hidden flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(event.currentTarget);
        }}
      >
        <DialogBody>
          <Inset as="p" className="text-secondary text-muted">
            Use a separate key for each program.
          </Inset>
          <TextField
            id="api-key-name"
            label="Program name"
            value={name}
            onChange={(value) => {
              setName(value);
              setError('');
            }}
            required
            autoFocus
            error={error}
          />
          <SelectField
            id="api-key-access"
            label="Access"
            value={access}
            options={apiKeyAccessChoices}
            onChange={(value) =>
              setAccess(value === 'read' ? 'read' : 'change')
            }
            hint={apiKeyAccessHints[access]}
          />
          <SelectField
            id="api-key-expiry"
            label="Expires after"
            value={days}
            options={apiKeyExpiryChoices}
            onChange={setDays}
            hint="The program loses access when the key expires."
          />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Creating key' : 'Create key'}
          </Button>
        </DialogFooter>
      </Form>
    </SettingsDialog>
  );
}

/** Show the one-time secret in the section after key creation. */
function CreatedKey({
  created,
  onClose,
}: {
  readonly created: ApiKeyCreated;
  readonly onClose: () => void;
}): ReactNode {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(created.token);
      setCopied(true);
      setError('');
    } catch {
      setError('The key could not be copied. Select it and copy it.');
      document.getElementById('api-key-secret')?.focus();
    }
  }

  return (
    <Stack
      aria-label="Copy your API key"
      pad={3}
      gap={3}
      as="section"
      className="rounded-lg border border-edge-subtle"
    >
      <Inset as="h3" className="text-title-header text-strong">
        Copy your API key
      </Inset>
      <Inset id="api-key-secret-help" as="p" className="text-body text-strong">
        Copy this key now. You cannot read it again after you leave this
        section. Store it in a safe place. Do not put it in a web address.
      </Inset>
      <ReadOnlyField
        id="api-key-secret"
        label="API key"
        value={created.token}
        describedBy="api-key-secret-help"
      />
      {error === '' ? null : <Notice tone="problem" message={error} />}
      <Inline gap={2} justify="end" as="div">
        <Button
          variant="secondary"
          onClick={() => {
            void copy();
          }}
        >
          {copied ? 'Copied' : 'Copy key'}
        </Button>
        <Button onClick={onClose}>Done</Button>
      </Inline>
    </Stack>
  );
}

function RevokeKeyDialog({
  apiKey,
  onClose,
  onRevoked,
  returnFocus,
}: {
  readonly apiKey: ApiKey;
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
      const result = await revokeApiKey({ path: { keyId: apiKey.keyId } });
      if (
        result.data !== undefined ||
        problemCode(result.error) === 'not_found'
      )
        onRevoked();
      else setError(problemMessage(result.error));
    } catch {
      setError('The key could not be revoked. Try again.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <SettingsDialog
      open
      title="Revoke API key?"
      titleId="revoke-api-key-title"
      width="small"
      onClose={onClose}
      returnFocus={returnFocus}
    >
      <DialogBody>
        <p className="m-0 text-body text-strong">
          {apiKeyRevokeText(apiKey.name)}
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
        >
          {busy ? 'Revoking key' : 'Revoke key'}
        </Button>
      </DialogFooter>
    </SettingsDialog>
  );
}
