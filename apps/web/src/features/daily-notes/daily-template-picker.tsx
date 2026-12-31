import {
  Stack,
  Grid,
  Inset,
  Button,
  DialogBody,
  DialogFooter,
  LoadingState,
  Notice,
  TextField,
  TemplateIcon,
  rowClassName,
} from '@tidynotebook/ui';

/** Daily notes use the same template list rules and preview as note creation. */
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useParams } from 'react-router';
import type { DailyNoteSettings } from '@tidynotebook/core';

import { useLocalStore } from '../../app/store.ts';
import { useSession } from '../../app/session.ts';
import { useFiles } from '../../shell/files-context.ts';
import { useNow } from '../../shell/now.ts';
import { readNoteText } from '../../shell/note-text.ts';
import { templateChoices } from '../../lib/templates.ts';
import {
  templatePreviewText,
  templatePreviewHighlights,
} from '../../lib/template-note.ts';
import { effectiveTemplateId } from '../../lib/daily-note.ts';
import { dailyNotePreview } from '../../lib/daily-note-settings.ts';
import { displayNoteName } from '../../lib/note-name.ts';
import { SettingChoiceRow } from '../accounts/settings-section.tsx';
import { SettingsDialog } from '../accounts/settings-dialog.tsx';
import { useTemplates } from '../templates/templates-context.ts';
import { today, useAccountZone } from './account-day.ts';
const NotePreview = lazy(() => import('../editor/note-preview.tsx'));

const previewWords = {
  label: 'Daily note preview',
  emptyText: 'This template is empty. New notes will start blank.',
  failedText: 'The preview could not be shown. Choose the template again.',
};

export function DailyTemplatePicker({
  settings,
  readOnly,
  onSave,
}: {
  readonly settings: DailyNoteSettings;
  readonly readOnly: boolean;
  readonly onSave: (id: string | null, name: string) => void;
}): ReactNode {
  const files = useFiles();
  const current = effectiveTemplateId(settings, files.notes);
  const nameOf = (id: string | null): string => {
    const note = files.notes.find((note) => note.fileId === id);
    return note === undefined
      ? 'No template'
      : displayNoteName(note.path.split('/').at(-1) ?? note.path);
  };
  const [open, setOpen] = useState(false);
  return (
    <>
      <SettingChoiceRow
        label="Template"
        help="Fills each new daily note."
        value={nameOf(current)}
        disabled={files.loading}
        stackValueOnPhone
        onClick={readOnly ? undefined : () => setOpen(true)}
      />
      {open && !readOnly ? (
        <TemplateSelection
          settings={settings}
          selected={current}
          onClose={() => setOpen(false)}
          onSave={(templateFileId) => {
            onSave(templateFileId, nameOf(templateFileId));
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

/** Why the list has no template to choose. */
function NoMatch({
  folder,
  isEmpty,
}: {
  readonly folder: string;
  readonly isEmpty: boolean;
}): ReactNode {
  return (
    <Inset
      as="p"
      padX={{ fine: 2, coarse: 3 }}
      padY={2}
      className="text-secondary text-muted"
    >
      {isEmpty
        ? `No templates in ${folder}. Add a note to this folder to use it as a template.`
        : 'No matching templates.'}
    </Inset>
  );
}

function TemplateSelection({
  settings,
  selected: initial,
  onClose,
  onSave,
}: {
  readonly settings: DailyNoteSettings;
  readonly selected: string | null;
  readonly onClose: () => void;
  readonly onSave: (id: string | null) => void;
}): ReactNode {
  const files = useFiles();
  const templates = useTemplates();
  const store = useLocalStore().store;
  const accountId = useSession().account?.accountId ?? null;
  const zone = useAccountZone();
  const { workspaceId = '' } = useParams();
  const [selected, setSelected] = useState(initial);
  const [search, setSearch] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [preview, setPreview] = useState<{
    id: string;
    text: string | null;
  } | null>(null);
  const instant = new Date(useNow());
  const folder =
    templates.settings.status === 'ready'
      ? templates.settings.settings.folder
      : null;
  const choices = useMemo(
    () => (folder === null ? [] : templateChoices(files.notes, folder, null)),
    [files.notes, folder],
  );
  const current = files.notes.find((note) => note.fileId === initial);
  const outside =
    current !== undefined &&
    !choices.some((choice) => choice.id === current.fileId)
      ? current
      : null;
  const matching = choices.filter((choice) =>
    `${choice.label} ${choice.detail ?? ''}`
      .toLocaleLowerCase()
      .includes(search.toLocaleLowerCase()),
  );
  const chosen = files.notes.find((note) => note.fileId === selected);
  const ready = preview?.id === selected ? preview : null;
  useEffect(() => {
    if (selected === null || store === null || accountId === null) return;
    let cancelled = false;
    void readNoteText(store, accountId, workspaceId, selected).then((text) => {
      if (!cancelled) setPreview({ id: selected, text });
    });
    return () => {
      cancelled = true;
    };
  }, [selected, store, accountId, workspaceId, attempt]);
  const previewPath = dailyNotePreview(today(zone), settings);
  const name = previewPath.split('/').at(-1) ?? previewPath;
  const choose = (id: string | null): void => {
    if (id !== selected) setPreview(null);
    setSelected(id);
  };
  return (
    <SettingsDialog
      open
      onClose={onClose}
      title="Choose template"
      description="Choose what each new daily note starts with."
      titleId="daily-template-title"
      level
    >
      <DialogBody>
        <Grid gap={4} as="div" className="min-w-0 grid-cols-1 lg:grid-cols-2">
          <Stack gap={2} className="min-w-0">
            <TextField
              id="daily-template-search"
              listSearch
              label="Search templates"
              value={search}
              onChange={setSearch}
              autoFocus
            />
            <div
              className="lg:h-80 lg:overflow-y-auto"
              role="group"
              aria-label="Templates"
            >
              <div
                role="presentation"
                onKeyDown={(event) => {
                  if (
                    !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)
                  )
                    return;
                  const buttons = [
                    ...event.currentTarget.querySelectorAll('button'),
                  ];
                  const at = buttons.findIndex(
                    (button) => button === event.target,
                  );
                  if (at < 0) return;
                  event.preventDefault();
                  const next =
                    event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? buttons.length - 1
                        : (at +
                            (event.key === 'ArrowDown' ? 1 : -1) +
                            buttons.length) %
                          buttons.length;
                  buttons[next]?.focus();
                }}
              >
                <button
                  type="button"
                  className={rowClassName({
                    selected: selected === null,
                    className: 'ui-list-row w-full text-left',
                  })}
                  aria-pressed={selected === null}
                  onClick={() => choose(null)}
                >
                  No template
                </button>
                {outside === null ? null : (
                  <button
                    type="button"
                    className={rowClassName({
                      selected: selected === outside.fileId,
                      className: 'ui-list-row w-full text-left',
                    })}
                    aria-pressed={selected === outside.fileId}
                    onClick={() => choose(outside.fileId)}
                  >
                    {displayNoteName(
                      outside.path.split('/').at(-1) ?? outside.path,
                    )}{' '}
                    <span className="text-secondary text-muted">
                      Current template
                    </span>
                  </button>
                )}
                {folder === null ? (
                  <Notice
                    tone="info"
                    message="Template settings are not available yet."
                  />
                ) : files.loading ? (
                  <LoadingState label="Loading templates" />
                ) : matching.length === 0 ? (
                  <NoMatch folder={folder} isEmpty={choices.length === 0} />
                ) : (
                  matching.map((choice) => (
                    <button
                      type="button"
                      key={choice.id}
                      className={rowClassName({
                        selected: selected === choice.id,
                        className: 'ui-list-row w-full text-left',
                      })}
                      aria-pressed={selected === choice.id}
                      onClick={() => choose(choice.id)}
                    >
                      <TemplateIcon />
                      <span className="min-w-0 flex-1 truncate">
                        {choice.label}
                      </span>
                      {choices.some(
                        (other) =>
                          other.id !== choice.id &&
                          other.label === choice.label,
                      ) ? (
                        <span className="text-secondary text-muted">
                          {choice.detail}
                        </span>
                      ) : null}
                    </button>
                  ))
                )}
              </div>
            </div>
            {files.limitNotice === null ? null : (
              <Notice tone="info" message="Some templates may be missing." />
            )}
          </Stack>
          <Stack
            as="section"
            gap={2}
            aria-label="Template preview"
            className="min-w-0 lg:h-96 lg:overflow-y-auto"
          >
            <h3 className="ui-group-heading text-group text-muted lg:sr-only">
              Preview
            </h3>
            {selected === null ? (
              <Inset as="p" className="text-secondary text-muted">
                Daily notes will start empty.
              </Inset>
            ) : store === null || accountId === null || chosen === undefined ? (
              <Notice
                tone="info"
                message="The template is not available on this device."
              />
            ) : ready === null ? (
              <LoadingState label="Loading template" />
            ) : ready.text === null ? (
              <>
                <Notice
                  tone="problem"
                  message="The template could not be read."
                />
                <Button
                  variant="secondary"
                  onClick={() => {
                    setPreview(null);
                    setAttempt((value) => value + 1);
                  }}
                >
                  Try again
                </Button>
              </>
            ) : (
              <Suspense fallback={<LoadingState label="Loading preview" />}>
                <NotePreview
                  store={store}
                  accountId={accountId}
                  workspaceId={workspaceId}
                  path={chosen.path}
                  text={templatePreviewText(ready.text, name, instant)}
                  {...previewWords}
                  expandOnPhone
                  highlights={templatePreviewHighlights(
                    ready.text,
                    name,
                    instant,
                  )}
                />
              </Suspense>
            )}
          </Stack>
        </Grid>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={
            selected !== null &&
            (ready?.text === null ||
              ready === null ||
              chosen === undefined ||
              store === null ||
              accountId === null)
          }
          onClick={() => onSave(selected)}
        >
          Done
        </Button>
      </DialogFooter>
    </SettingsDialog>
  );
}
