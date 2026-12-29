import {
  FormProblem,
  Form,
  Card,
  Inline,
  SectionHeading,
  Stack,
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  LoadingState,
  Notice,
  SelectField,
  TextAreaField,
  TextField,
  useValidationFocus,
} from '@tidynotebook/ui';

import { ListResult } from './result-notice.tsx';
import { SettingsDialog } from './settings-dialog.tsx';
import { SettingChoiceRow, SettingActionRow } from './settings-section.tsx';
/** Administration settings use rows and draft forms in the Settings frame.
 * A save uses the generated API. Cancel leaves the stored settings unchanged.
 */
import { useEffect, useState, type ReactNode } from 'react';
import {
  getLegalDocumentSettings,
  removeLegalDocument,
  removeMailSettings,
  sendTestMessage,
  updateLegalDocument,
  updateMailSettings,
  type LegalSettings,
  type MailSecurity,
  type MailSettings,
} from '@tidynotebook/api-client';

import { problemMessage } from '../../app/problem-message.ts';
import { allWordsSaved } from '../../pwa/input-hold.ts';
import { problemCode } from '../../lib/problem-text.ts';
import {
  blankFields,
  blanksOf,
  defaultMailPort,
  legalAddressError,
  legalDocumentRows,
  legalRemovedText,
  mailFailureReasonOf,
  mailFailureText,
  mailFormChanged,
  mailErrorsAfter,
  mailFormErrors,
  mailPortOf,
  mailSecurityOf,
  mailSecurityOptions,
  portAfterSecurity,
  textToSave,
  unfinishedText,
  type LegalDocumentRowName,
  type MailForm,
  type MailFormErrors,
} from '../../lib/installation-settings.ts';
import { productName } from '@tidynotebook/core';

/** The outcome of the last action of a section, which it states in place. */
type Outcome = {
  readonly tone: 'success' | 'problem';
  readonly message: string;
};

const noOutcome: Outcome = { tone: 'success', message: '' };

/** The sentence of a test message, from its answer. */
async function testOutcome(): Promise<Outcome> {
  const result = await sendTestMessage();
  if (result.data !== undefined)
    return {
      tone: 'success',
      message: `A test message went to ${result.data.to}. Check that it arrived in the inbox and not in spam.`,
    };
  return {
    tone: 'problem',
    message:
      problemCode(result.error) === 'mail_failed'
        ? mailFailureText(mailFailureReasonOf(result.error))
        : problemMessage(result.error),
  };
}

/** The body of the mail section. */
export function MailSettingsBody({
  mail,
  onSaved,
}: {
  readonly mail: MailSettings;
  /** Reads the page again after a change. */
  readonly onSaved: () => void;
}): ReactNode {
  if (mail.source === 'environment') return <EnvironmentMail />;
  return <MailSettingsForm mail={mail} onSaved={onSaved} />;
}

/** The mail server that the server environment sets, with its test. */
function EnvironmentMail(): ReactNode {
  const [outcome, setOutcome] = useState<Outcome>(noOutcome);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <ListResult {...outcome} />
      <SettingActionRow
        label="Send a test message"
        actionLabel="Send a test message"
        busyText={busy && 'Sending a test message'}
        onClick={() => {
          setBusy(true);
          setOutcome(noOutcome);
          void testOutcome().then((next) => {
            setBusy(false);
            setOutcome(next);
          });
        }}
      />
    </>
  );
}

/** The form of a mail server that the stored settings hold. */
function formOf(mail: MailSettings): MailForm {
  const security: MailSecurity = mail.security ?? 'starttls';
  return {
    host: mail.host ?? '',
    security,
    port: String(mail.port ?? defaultMailPort[security]),
    username: mail.username ?? '',
    password: '',
    sender: mail.sender ?? '',
  };
}

function MailFooter({
  canSave,
  saving,
  result,
  onCancel,
}: {
  readonly canSave: boolean;
  readonly saving: boolean;
  readonly result: Outcome;
  readonly onCancel: () => void;
}): ReactNode {
  return (
    <DialogFooter problem={<FormProblem {...result} />}>
      <Button variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
      <Button type="submit" disabled={!canSave} busyText={saving && 'Saving'}>
        Save
      </Button>
    </DialogFooter>
  );
}

const passwordLost: Outcome = {
  tone: 'problem',
  message:
    'The server can no longer read the saved password. Enter it again and save.',
};

/** The actions of a saved mail server. */
function MailServerActions({
  working,
  changed,
  onTest,
  onRemove,
}: {
  readonly working: MailWork | null;
  /** The form has words that no save has, so a test would not try them. */
  readonly changed: boolean;
  readonly onTest: () => void;
  readonly onRemove: () => void;
}): ReactNode {
  const busy = working !== null;
  return (
    <Card responsive>
      <SettingActionRow
        label="Send a test message"
        actionLabel="Send a test message"
        disabled={busy || changed}
        busyText={working === 'test' && 'Sending a test message'}
        onClick={onTest}
      />
      <SettingActionRow
        label="Remove mail server…"
        actionLabel="Remove mail server"
        danger
        disabled={busy}
        busyText={working === 'remove' && 'Removing the mail server'}
        onClick={onRemove}
      />
    </Card>
  );
}

type MailWork = 'save' | 'test' | 'remove';

/** Fill the fixed Mail section so only its body scrolls above the actions. */
function MailSettingsForm({
  mail,
  onSaved,
}: {
  readonly mail: MailSettings;
  readonly onSaved: () => void;
}): ReactNode {
  const saved = formOf(mail);
  const [form, setForm] = useState<MailForm>(saved);
  const [fieldErrors, setFieldErrors] = useState<MailFormErrors>({});
  const focusInvalid = useValidationFocus();
  const [outcome, setOutcome] = useState<Outcome>(noOutcome);
  const [working, setWorking] = useState<MailWork | null>(null);
  const [confirming, setConfirming] = useState(false);
  const busy = working !== null;
  // A stored server that changes is what the fields show next. A read of the
  // page that another section caused keeps what the person typed.
  const savedKey = JSON.stringify(saved);
  useEffect(() => {
    setForm(formOf(mail));
  }, [savedKey]);
  const changed = mailFormChanged(saved, form);
  const stored = mail.source === 'application';
  // A saved password belongs to its user name, so a new user name needs one.
  const keepsPassword =
    mail.passwordStored &&
    form.username.trim() !== '' &&
    form.username.trim() === mail.username;
  const lostPassword = stored && mail.username !== null && !mail.passwordStored;

  const update = (change: Partial<MailForm>): void => {
    setForm((current) => ({ ...current, ...change }));
    setFieldErrors((current) => mailErrorsAfter(current, form, change));
    setOutcome(noOutcome);
  };

  const run = (kind: MailWork, action: () => Promise<Outcome>): void => {
    if (busy) return;
    setWorking(kind);
    setOutcome(noOutcome);
    void action().then((next) => {
      setWorking(null);
      setOutcome(next);
    });
  };

  const save = (scope: HTMLFormElement): void => {
    const port = mailPortOf(form.port);
    const name = form.username.trim();
    const errors = mailFormErrors(form, keepsPassword);
    setFieldErrors(errors);
    if (port === null || Object.keys(errors).length > 0) {
      focusInvalid(scope);
      return;
    }
    run('save', async () => {
      const result = await updateMailSettings({
        body: {
          host: form.host.trim(),
          port,
          security: form.security,
          sender: form.sender.trim(),
          ...(name === '' ? {} : { username: name }),
          ...(name === '' || form.password === ''
            ? {}
            : { password: form.password }),
        },
      });
      if (result.error !== undefined)
        return { tone: 'problem', message: problemMessage(result.error) };
      // The server has the password now, and an empty field keeps it there.
      setForm((current) => ({ ...current, password: '' }));
      onSaved();
      return {
        tone: 'success',
        message: 'The mail server is saved. Send a test message to check it.',
      };
    });
  };

  const remove = (): void => {
    setConfirming(false);
    run('remove', async () => {
      const result = await removeMailSettings();
      if (result.error !== undefined)
        return { tone: 'problem', message: problemMessage(result.error) };
      onSaved();
      return {
        tone: 'success',
        message:
          'The mail server is removed. An invitation shows its link once again.',
      };
    });
  };

  return (
    <Form
      regions
      section
      fill
      noValidate
      className="ui-dialog-form"
      {...(changed ? {} : allWordsSaved)}
      onSubmit={(event): void => {
        event.preventDefault();
        save(event.currentTarget);
      }}
    >
      <DialogBody>
        <Stack as="section" aria-labelledby="mail-connection" gap={3}>
          <SectionHeading id="mail-connection" label="Connection" />
          <Inline gap={3} align="start" className="w-full" data-field-set="">
            <div className="min-w-0 flex-1">
              <TextField
                id="mail-host"
                longestError="Enter only the server name."
                label="Server"
                error={fieldErrors.host}
                value={form.host}
                placeholder="smtp.example.com"
                autoComplete="off"
                required
                onChange={(host) => {
                  update({ host });
                }}
              />
            </div>
            <div className="w-28 shrink-0" data-short-field="">
              <TextField
                id="mail-port"
                longestError="Use 1 to 65535."
                label="Port"
                value={form.port}
                required
                error={fieldErrors.port}
                onChange={(port) => {
                  update({ port });
                }}
              />
            </div>
          </Inline>
          <SelectField
            id="mail-security"
            label="Security"
            value={form.security}
            options={mailSecurityOptions}
            hint="TLS and STARTTLS protect the connection."
            onChange={(value) => {
              const next = mailSecurityOf(value);
              if (next === null) return;
              update({
                security: next,
                port: portAfterSecurity(form.port, form.security, next),
              });
            }}
          />
        </Stack>
        <Stack as="section" aria-labelledby="mail-sign-in" gap={3}>
          <SectionHeading id="mail-sign-in" label="Sign-in" />
          <Stack gap={1} pad={0} as="fieldset" className="min-w-0 border-0">
            <Stack gap={3}>
              <TextField
                id="mail-username"
                label="User name"
                describedBy="mail-password-hint"
                value={form.username}
                autoComplete="off"
                onChange={(username) => update({ username })}
              />
              <TextField
                id="mail-password"
                label="Password"
                hint={
                  keepsPassword
                    ? 'Leave the password empty to keep the saved one. Leave both fields empty if the server does not need an account.'
                    : 'Leave both fields empty if the server does not need an account.'
                }
                value={form.password}
                inputType="password"
                autoComplete="new-password"
                error={fieldErrors.password ?? ''}
                onChange={(password) => {
                  update({ password });
                }}
              />
            </Stack>
          </Stack>
        </Stack>
        <Stack as="section" aria-labelledby="mail-sending" gap={3}>
          <SectionHeading id="mail-sending" label="Sending" />
          <TextField
            id="mail-sender"
            label="Sender"
            error={fieldErrors.sender}
            value={form.sender}
            placeholder={`${productName} <no-reply@notes.example.com>`}
            autoComplete="off"
            required
            hint="An address that the mail server lets you send from."
            onChange={(sender) => {
              update({ sender });
            }}
          />
        </Stack>
        {stored ? (
          <MailServerActions
            working={working}
            changed={changed}
            onTest={() => run('test', testOutcome)}
            onRemove={() => setConfirming(true)}
          />
        ) : null}
      </DialogBody>
      <MailFooter
        result={outcome.message === '' && lostPassword ? passwordLost : outcome}
        canSave={!busy && changed}
        saving={working === 'save'}
        onCancel={() => {
          setForm(formOf(mail));
          setFieldErrors({});
          setOutcome(noOutcome);
        }}
      />
      {confirming ? (
        <ConfirmRemoval
          title="Remove the mail server?"
          message="The server sends no email, and the saved password goes for good. An invitation shows its link once again."
          action="Remove mail server"
          onCancel={() => setConfirming(false)}
          onConfirm={remove}
        />
      ) : null}
    </Form>
  );
}

/** The small dialog before saved or typed words go for good. */
function ConfirmRemoval({
  title,
  message,
  action,
  cancel = 'Cancel',
  onCancel,
  onConfirm,
}: {
  readonly title: string;
  readonly message: string;
  readonly action: string;
  readonly cancel?: string;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}): ReactNode {
  return (
    <Dialog
      open
      title={title}
      titleId="confirm-removal-title"
      width="small"
      onClose={onCancel}
    >
      <DialogBody>
        <p className="m-0 text-body text-strong">{message}</p>
      </DialogBody>
      <DialogFooter fullSecondary>
        <Button
          variant={cancel === 'Cancel' ? 'ghost' : 'secondary'}
          onClick={onCancel}
        >
          {cancel}
        </Button>
        <Button variant="danger" onClick={onConfirm}>
          {action}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}

/** The body of the legal documents section. */
export function LegalDocumentsBody({
  legal,
  onSaved,
}: {
  readonly legal: LegalSettings;
  readonly onSaved: () => void;
}): ReactNode {
  const [editing, setEditing] = useState<LegalDocumentRowName | null>(null);
  const [typed, setTyped] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const locked = legal.source === 'environment';
  const title =
    legalDocumentRows.find((row) => row.name === editing)?.title ?? 'Document';
  const end = (): void => {
    setEditing(null);
    setTyped(false);
    setLeaving(false);
  };
  const close = (): void => {
    if (typed) setLeaving(true);
    else end();
  };
  return (
    <Card responsive>
      {legalDocumentRows.map((row) => (
        <SettingChoiceRow
          key={row.name}
          label={row.title}
          help={locked ? 'Set by the server configuration.' : ''}
          value={legal[row.name] == null ? 'Not added' : 'Added'}
          disabled={locked}
          onClick={() => setEditing(row.name)}
        />
      ))}
      {editing === null ? null : (
        <SettingsDialog
          open
          title={title}
          titleId="legal-document-title"
          level
          onClose={close}
        >
          <LegalDocumentEditor
            name={editing}
            onTyped={() => setTyped(true)}
            onClose={close}
            onSaved={() => {
              end();
              onSaved();
            }}
          />
        </SettingsDialog>
      )}
      {leaving ? (
        <ConfirmRemoval
          title="Close without saving?"
          message={`Your changes in ${title} are not saved.`}
          action="Close without saving"
          cancel="Keep editing"
          onCancel={() => setLeaving(false)}
          onConfirm={end}
        />
      ) : null}
    </Card>
  );
}

/** The form of one document, once its read finished. */
type LegalForm = {
  readonly template: string;
  readonly kind: 'text' | 'address';
  /** The text as the person wrote it, with the blanks that remain. */
  readonly text: string;
  readonly url: string;
  readonly version: string;
};

/** Today as a version, for example 2026-10-01. */
function todayVersion(): string {
  return new Date().toISOString().slice(0, 10);
}

/** One field for each blank that the text of a document still has. */
function BlankFields({
  fields,
  values,
  onChange,
}: {
  readonly fields: ReturnType<typeof blankFields>;
  readonly values: Readonly<Record<string, string>>;
  readonly onChange: (blank: string, value: string) => void;
}): ReactNode {
  if (fields.length === 0) return null;
  return (
    <Stack gap={1} pad={0} as="fieldset" className="min-w-0 border-0">
      <legend className="ui-settings-form-legend text-label text-strong">
        Facts of your service
      </legend>
      <Stack gap={3}>
        <p className="m-0 text-secondary text-muted">
          Each fact fills its place in the text below.
        </p>
        <Stack gap={3}>
          {fields.map((field, index) => (
            <div key={field.blank}>
              <TextField
                id={`legal-blank-${String(index)}`}
                label={field.label}
                value={values[field.blank] ?? ''}
                autoComplete="off"
                onChange={(value) => onChange(field.blank, value)}
              />
            </div>
          ))}
        </Stack>
      </Stack>
    </Stack>
  );
}

/** The editor of one legal document, in place of the list of the section. */
function LegalDocumentEditor({
  name,
  onTyped,
  onClose,
  onSaved,
}: {
  readonly name: LegalDocumentRowName;
  /** The form has words that no save has. */
  readonly onTyped: () => void;
  readonly onClose: () => void;
  readonly onSaved: (title: string) => void;
}): ReactNode {
  const title =
    legalDocumentRows.find((row) => row.name === name)?.title ?? 'Document';
  const [form, setForm] = useState<LegalForm | null>(null);
  const [loadFailure, setLoadFailure] = useState('');
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [failure, setFailure] = useState('');
  const [addressError, setAddressError] = useState<string>();
  const focusInvalid = useValidationFocus();
  const [existing, setExisting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void getLegalDocumentSettings({ path: { document: name } }).then(
      (result) => {
        if (cancelled) return;
        if (result.data === undefined) {
          setLoadFailure(problemMessage(result.error));
          return;
        }
        const stored = result.data.document;
        setExisting(stored !== null);
        setForm({
          template: result.data.template,
          kind: stored?.kind ?? 'text',
          // A new document starts from the template, so its blanks show at
          // once as fields.
          text: stored?.text ?? result.data.template,
          url: stored?.url ?? '',
          version: stored?.version ?? todayVersion(),
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [name]);

  if (form === null)
    return loadFailure === '' ? (
      <LoadingState shape="list" rows={3} label="Loading document" />
    ) : (
      <Notice tone="problem" message={loadFailure}>
        <Button variant="secondary" size="compact" onClick={onClose}>
          Back
        </Button>
      </Notice>
    );

  const version = form.version.trim();
  const fields = blankFields(form.text);
  // What a person types into a field fills its place in the text at once.
  const text = textToSave(form.text, values);
  const update = (change: Partial<LegalForm>): void => {
    setForm({ ...form, ...change });
    setFailure('');
    if (change.url !== undefined) setAddressError(undefined);
    onTyped();
  };

  const save = (scope: HTMLFormElement): void => {
    if (busy) return;
    const problem =
      form.kind === 'address' ? legalAddressError(form.url) : undefined;
    setAddressError(problem);
    if (problem !== undefined) {
      focusInvalid(scope);
      return;
    }
    if (form.kind === 'text') {
      const left = blankFields(text);
      if (left.length > 0) {
        setFailure(unfinishedText(left.map((field) => field.blank)));
        return;
      }
    }
    setFailure('');
    setBusy(true);
    void updateLegalDocument({
      path: { document: name },
      body:
        form.kind === 'text'
          ? { kind: 'text', text, version }
          : { kind: 'address', url: form.url.trim(), version },
    }).then((result) => {
      setBusy(false);
      if (result.error !== undefined) {
        setFailure(
          problemCode(result.error) === 'legal_document_unfinished'
            ? unfinishedText(blanksOf(result.error))
            : problemMessage(result.error),
        );
        return;
      }
      onSaved(title.toLowerCase());
    });
  };

  return (
    <Form
      regions
      className="ui-dialog-form"
      aria-label={title}
      onSubmit={(event): void => {
        event.preventDefault();
        save(event.currentTarget);
      }}
    >
      <DialogBody>
        <SelectField
          id="legal-kind"
          label="Source"
          value={form.kind}
          options={[
            { value: 'text', label: 'Text on this server' },
            { value: 'address', label: 'Page on another site' },
          ]}
          onChange={(value) => {
            update({ kind: value === 'address' ? 'address' : 'text' });
          }}
        />
        {form.kind === 'address' ? (
          <TextField
            id="legal-url"
            label="Address"
            value={form.url}
            placeholder="https://example.com/terms"
            autoComplete="off"
            required
            error={addressError}
            onChange={(url) => {
              update({ url });
            }}
          />
        ) : (
          <Stack gap={12} data-field-set="">
            <BlankFields
              fields={fields}
              values={values}
              onChange={(blank, value) => {
                setValues((current) => ({ ...current, [blank]: value }));
                setFailure('');
                onTyped();
              }}
            />
            <TextAreaField
              id="legal-text"
              label="Text in Markdown"
              value={text}
              required
              hint={`The template states what ${productName} keeps and where it sends data. It is not legal advice. Ask a person who knows the law of your country to read the document.`}
              onChange={(next) => {
                // An edit of the text keeps what the fields filled, and the
                // blanks that remain stay fields.
                update({ text: next });
                setValues({});
              }}
            />
          </Stack>
        )}
        <TextField
          id="legal-version"
          label="Version"
          value={form.version}
          required
          hint="The page of the document states its version. A new version asks every person to accept the document again. Keep the version for a fixed typo."
          onChange={(next) => {
            update({ version: next });
          }}
        />
        <Card responsive>
          <SettingActionRow
            label="Start again from template"
            actionLabel="Start again from template"
            onClick={() => {
              update({ kind: 'text', text: form.template });
              setValues({});
            }}
          />
          {existing ? (
            <SettingActionRow
              label={`Remove ${title.toLowerCase()}…`}
              actionLabel={`Remove ${title.toLowerCase()}`}
              danger
              busyText={busy && `Remove ${title.toLowerCase()}`}
              onClick={() => setConfirming(true)}
            />
          ) : null}
        </Card>
      </DialogBody>
      <DialogFooter problem={<FormProblem message={failure} />}>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={
            version === '' ||
            (form.kind === 'text' ? text.trim() === '' : form.url.trim() === '')
          }
          busyText={busy && 'Saving'}
        >
          Done
        </Button>
      </DialogFooter>
      {confirming ? (
        <ConfirmRemoval
          title={`Remove ${title.toLowerCase()}?`}
          message="This document is removed from this server."
          action={`Remove ${title.toLowerCase()}`}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            setBusy(true);
            void removeLegalDocument({ path: { document: name } }).then(
              (result) => {
                setBusy(false);
                if (result.error !== undefined) {
                  setFailure(problemMessage(result.error));
                  return;
                }
                onSaved(legalRemovedText(title.toLowerCase()));
              },
            );
          }}
        />
      ) : null}
    </Form>
  );
}
