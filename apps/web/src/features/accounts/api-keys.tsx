import {
  CardPart,
  Form,
  ListRow,
  Inset,
  Stack,
  Inline,
  Button,
  DialogBody,
  DialogFooter,
  MetaFacts,
  FormProblem,
  PlusIcon,
  ReadOnlyField,
  SelectField,
  TextField,
  SectionAddAction,
} from '@tidynotebook/ui';

import { SettingsDialog } from './settings-dialog.tsx';
/** Personal API keys are account controls, shared by every API client. */
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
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
import { LoadProblem } from './load-problem.tsx';
import { useWaitsForLists } from './settings-lists-context.ts';
import {
  SettingListLoading,
  SettingMessage,
  SettingsSection,
} from './settings-section.tsx';
import { usePhoneSettings } from './use-phone-settings.ts';

const fullText =
  'Your account has 25 API keys. Revoke a key before you create another.';

function ApiKeyRow({
  apiKey,
  buttonRef,
  onRevoke,
}: {
  readonly apiKey: ApiKey;
  readonly buttonRef: Ref<HTMLButtonElement> | undefined;
  readonly onRevoke: () => void;
}): ReactNode {
  const now = useNow();
  return (
    <ListRow
      label={apiKey.name}
      help={<MetaFacts as="span" facts={apiKeyRowFacts(apiKey, now)} />}
      control={
        <Button
          variant="secondary"
          tone="danger"
          label={`Revoke ${apiKey.name}`}
          buttonRef={buttonRef}
          onClick={onRevoke}
        >
          Revoke
        </Button>
      }
    />
  );
}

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
  const isFull = (keys?.length ?? maxApiKeys) >= maxApiKeys;
  const waits = useWaitsForLists('api-keys', keys !== null || error !== '');
  const shown = waits ? null : keys;
  // The row keeps its place while the keys load, so it pushes nothing down.
  const createRow = phone ? (
    <ListRow
      as="button"
      density="setting"
      buttonRef={createButton}
      aria-label="Create API key"
      className={`text-left ${shown === null ? 'invisible' : ''}`}
      labelTone="accent"
      label="Create API key"
      leading={<PlusIcon />}
      disabled={isFull}
      onClick={() => setCreating(true)}
    />
  ) : null;
  return (
    <SettingsSection
      section={sectionOf(settingsSections, 'api-keys')}
      description="Let a program use your account and notes. Each key has your current access, or can only read. No key can change a read-only folder. Keep it as safe as your password."
      action={
        phone ? undefined : (
          <Inline className="grow" justify="end">
            <SectionAddAction
              label="Create API key"
              buttonRef={createButton}
              disabled={waits || isFull}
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
      <LoadProblem
        message={waits ? '' : error}
        waits={keys === null && error === ''}
        onRetry={() => setLoad((count) => count + 1)}
      />
      {shown === null ? (
        error === '' || waits ? (
          <>
            <SettingListLoading label="Loading API keys" />
            {createRow}
          </>
        ) : null
      ) : (
        <Stack gap={0} pad={0} as="ul">
          {shown.length === 0 ? (
            <SettingMessage as="li">No API keys yet.</SettingMessage>
          ) : (
            shown.map((key) => (
              <ApiKeyRow
                key={key.keyId}
                apiKey={key}
                buttonRef={key === shown[0] ? firstRevokeButton : undefined}
                onRevoke={() => setRevoking(key)}
              />
            ))
          )}
          {isFull ? <SettingMessage as="li">{fullText}</SettingMessage> : null}
          {createRow === null ? null : <li>{createRow}</li>}
        </Stack>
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
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const close = (): void => {
    if (!pending.current) onClose();
  };
  async function submit(): Promise<void> {
    if (pending.current) return;
    setFailure('');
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
      if (result.data === undefined)
        setFailure(
          problemCode(result.error) === 'api_key_limit'
            ? fullText
            : problemMessage(result.error),
        );
      else onCreated(result.data);
    } catch {
      setFailure('The key could not be created. Try again.');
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
          void submit();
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
        <DialogFooter problem={<FormProblem message={failure} />}>
          <Button variant="ghost" onClick={close} busy={busy}>
            Cancel
          </Button>
          <Button type="submit" busyText={busy && 'Creating key'}>
            Create key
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
    <CardPart as="section" aria-label="Copy your API key">
      <Stack gap={3}>
        <Inset as="h3" className="text-title-header text-strong">
          Copy your API key
        </Inset>
        <Inset
          id="api-key-secret-help"
          as="p"
          className="text-body text-strong"
        >
          Copy this key now. You cannot read it again after you leave this
          section. Store it in a safe place. Do not put it in a web address.
        </Inset>
        <ReadOnlyField
          id="api-key-secret"
          label="API key"
          value={created.token}
          describedBy="api-key-secret-help"
        />
        <Inline gap={2} justify="end" as="div">
          <Button
            variant="secondary"
            onClick={() => {
              void copy();
            }}
            doneText={copied && 'Copied'}
          >
            Copy key
          </Button>
          <Button onClick={onClose}>Done</Button>
        </Inline>
        <FormProblem message={error} />
      </Stack>
    </CardPart>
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
      </DialogBody>
      <DialogFooter problem={<FormProblem message={error} />}>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            void submit();
          }}
          busyText={busy && 'Revoking key'}
        >
          Revoke key
        </Button>
      </DialogFooter>
    </SettingsDialog>
  );
}
