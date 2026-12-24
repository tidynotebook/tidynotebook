import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  Button,
  ExternalLinkIcon,
  FileTextIcon,
  FieldValue,
  Inline,
  LinkIcon,
  PencilIcon,
  PlusIcon,
  Stack,
  TextField,
  buttonClassName,
} from '@tidynotebook/ui';
import { TaskFieldRow } from './task-choices.tsx';
import { NoteSourceName } from './note-source-name.tsx';
import type { SourceNote } from './note-source.ts';
import { sourceAddress, sourceHost } from './source-link.ts';

/**
 * The link to the place a task came from. An app sets it through the API;
 * a person can open it, change it, or remove it here.
 */
export function TaskSource({
  url,
  note,
  readOnly,
  editRequest,
  save,
  fallbackFocus,
}: {
  url: string | null;
  /** The note of this workspace that the link opens. */
  note: SourceNote | null;
  readOnly: boolean;
  editRequest: number;
  save: (url: string | null) => Promise<boolean>;
  /** Takes focus when the edit closes and the row has no edit button. */
  fallbackFocus: () => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const handledRequest = useRef(editRequest);
  const returnFocus = useRef(false);
  // A removed link stays hidden until the task refresh clears it, so focus
  // does not go to an edit button that is about to go away.
  const [removed, setRemoved] = useState<string | null>(null);
  useEffect(() => setRemoved(null), [url]);
  const address = url === removed ? null : sourceAddress(url);
  const editing = draft !== null;
  useLayoutEffect(() => {
    if (readOnly || editRequest === handledRequest.current) return;
    handledRequest.current = editRequest;
    setError('');
    setDraft(url ?? '');
  }, [editRequest, readOnly, url]);
  useLayoutEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);
  // After the form closes, the row can be gone: no link, or a removed one.
  useLayoutEffect(() => {
    if (editing || !returnFocus.current) return;
    returnFocus.current = false;
    if (editButton.current) editButton.current.focus();
    else fallbackFocus();
  });

  function stop() {
    returnFocus.current = true;
    setDraft(null);
    setError('');
  }
  async function remove() {
    setBusy(true);
    const saved = await save(null);
    setBusy(false);
    if (!saved) return setError('The link did not change. Try again.');
    setRemoved(url);
    stop();
  }
  async function commit() {
    if (draft === null || busy) return;
    const text = draft.trim();
    if (text === (url ?? '')) return stop();
    if (text && !sourceAddress(text)) {
      setError('Enter a link that starts with https:// or http://.');
      return;
    }
    setBusy(true);
    const saved = await save(text || null);
    setBusy(false);
    if (!saved) return setError('The link did not change. Try again.');
    if (!text) setRemoved(url);
    stop();
  }

  if (editing)
    return (
      <TaskFieldRow label="Source">
        {/* The editor owns Escape, so the details sheet or panel stays open. */}
        <div
          role="group"
          aria-label="Edit source link"
          data-dialog-escape="local"
        >
          <Stack
            gap={2}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              event.stopPropagation();
              // During a composition, Escape belongs to the input method.
              if (event.nativeEvent.isComposing) return;
              event.preventDefault();
              stop();
            }}
          >
            <TextField
              id={id}
              inputRef={input}
              label="Source link"
              hideLabel
              placeholder="https://"
              value={draft}
              error={error || undefined}
              onChange={setDraft}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void commit();
                }
              }}
            />
            <Inline gap={2} justify="end">
              {url && (
                <Button
                  variant="ghost"
                  size="compact"
                  tone="danger"
                  disabled={busy}
                  onClick={() => void remove()}
                >
                  Remove
                </Button>
              )}
              <Button
                variant="ghost"
                size="compact"
                disabled={busy}
                onClick={() => stop()}
              >
                Cancel
              </Button>
              <Button
                size="compact"
                disabled={busy}
                onClick={() => void commit()}
              >
                Save
              </Button>
            </Inline>
          </Stack>
        </div>
      </TaskFieldRow>
    );
  if (!address)
    return readOnly ? null : (
      <TaskFieldRow label="Source">
        <Button
          buttonRef={editButton}
          variant="ghost"
          size="field"
          icon={<PlusIcon />}
          onClick={() => {
            setError('');
            setDraft('');
          }}
        >
          Add source link
        </Button>
      </TaskFieldRow>
    );
  const host = sourceHost(address);
  return (
    <TaskFieldRow label="Source">
      <Inline gap={0} justify="between">
        <div className="min-w-0 flex-1">
          {note ? (
            <Link
              to={note.path}
              data-button-role="field"
              className={`${buttonClassName({ variant: 'ghost', size: 'field' })} max-w-full`}
            >
              <FieldValue icon={<FileTextIcon />}>
                <span className="min-w-0 truncate text-accent underline">
                  <NoteSourceName fileId={note.fileId} />
                </span>
              </FieldValue>
            </Link>
          ) : (
            <a
              href={address.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={'Open source, ' + host + ', opens in a new tab'}
              data-tooltip={address.href}
              data-button-role="field"
              className={`${buttonClassName({ variant: 'ghost', size: 'field' })} max-w-full`}
            >
              <FieldValue icon={<LinkIcon />}>
                <Inline gap={1} className="min-w-0">
                  <span className="truncate text-accent underline">{host}</span>
                  <ExternalLinkIcon className="size-icon-property shrink-0 text-muted" />
                </Inline>
              </FieldValue>
            </a>
          )}
        </div>
        {!readOnly && (
          <Button
            buttonRef={editButton}
            variant="ghost"
            iconSize="row"
            icon={<PencilIcon />}
            label="Edit source link"
            onClick={() => {
              setError('');
              setDraft(url ?? '');
            }}
          />
        )}
      </Inline>
    </TaskFieldRow>
  );
}
