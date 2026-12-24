/**
 * Every note that answers a search, with each of its places.
 *
 * The part of the address after `#` holds the query and the order, so a
 * reload, the back button and a bookmark give the same list.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { ExcerptPart } from '@tidynotebook/core';
import type { ListedNote, NoteSort } from '@tidynotebook/sync';
import {
  Button,
  EmptyState,
  FileTextIcon,
  Inline,
  Inset,
  LoadingState,
  Page,
  PageHeader,
  SearchIcon,
  Segment,
  SegmentedControl,
  Stack,
  TextField,
  isTouchInput,
  rowClassName,
} from '@tidynotebook/ui';
import { useSession } from '../../app/session.ts';
import { useLocalStore } from '../../app/store.ts';
import type { NoteSummary } from '../../lib/note-list.ts';
import { noteRowMeta } from '../../lib/note-row.ts';
import { filterChoices, openFilterHint } from '../../lib/palette-filters.ts';
import { placeOfExcerpt } from '../../lib/place-in-note.ts';
import {
  searchAddress,
  searchOfHash,
  searchTitle,
} from '../../lib/search-address.ts';
import { morePlaces, searchNotice } from '../../lib/search-words.ts';
import { noteCount } from '../../lib/tags.ts';
import {
  preloadNoteOnFocus,
  preloadNoteOnPointer,
} from '../../note-modules.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { useFiles } from '../../shell/files-context.ts';
import { useNow } from '../../shell/now.ts';
import { useTagsToType } from '../../shell/use-palette-search.ts';
import { useKeptOffset } from '../notes/kept-offset.ts';
import { useNoteSearch } from './use-note-search.ts';

/** How many notes the page lists at first, and with each press for more. */
const pageSize = 50;

/** How many places of a note show before a person asks for all of them. */
const firstPlaces = 3;

/** Safari refuses an address that changes more than 100 times in 30 s. */
const addressDelayMs = 400;

/** The list that a person made longer, for the way back from a note. */
let keptLimit: { readonly address: string; readonly limit: number } | null =
  null;

const sortNames: readonly (readonly [NoteSort, string])[] = [
  ['match', 'Best match'],
  ['changed', 'Last changed'],
  ['name', 'Name'],
];

function PlaceText({
  excerpt,
}: {
  readonly excerpt: readonly ExcerptPart[];
}): ReactNode {
  return excerpt.map((part, index) =>
    part.marked ? (
      <mark key={index} className="bg-transparent text-label text-accent">
        {part.text}
      </mark>
    ) : (
      <span key={index}>{part.text}</span>
    ),
  );
}

/** One note with its places. Each place opens the note there. */
function NoteResult({
  note,
  to,
  updatedAt,
  now,
}: {
  readonly note: ListedNote;
  readonly to: string;
  readonly updatedAt: string | null;
  readonly now: number;
}): ReactNode {
  const [all, setAll] = useState(false);
  const { name, folder, when } = noteRowMeta(note.path, updatedAt ?? '', now);
  const places = all ? note.excerpts : note.excerpts.slice(0, firstPlaces);
  const hidden = note.excerpts.length - places.length;
  return (
    <li className="flex flex-col">
      <Link
        className={rowClassName({
          density: 'pageLink',
          inset: false,
          contentEdge: true,
          className: 'ui-list-row min-w-0',
        })}
        to={to}
        onFocus={preloadNoteOnFocus}
        onPointerEnter={preloadNoteOnPointer}
        aria-label={folder === null ? name : `${name}, in ${folder}`}
      >
        <span
          className="inline-flex shrink-0 items-center text-muted"
          aria-hidden="true"
        >
          <FileTextIcon />
        </span>
        <span className="min-w-0 flex-1 truncate text-body text-strong">
          {name}
          {folder === null ? null : (
            <span className="align-top text-secondary text-muted">
              {' '}
              · {folder}
            </span>
          )}
        </span>
        {updatedAt === null ? null : (
          <span className="shrink-0 text-secondary text-muted">{when}</span>
        )}
      </Link>
      {places.length === 0 ? null : (
        <Stack as="ul" padX={6} aria-label={`Places in ${name}`}>
          {places.map((excerpt, index) => (
            <li key={index}>
              <Link
                className={rowClassName({
                  density: 'pageLink',
                  inset: false,
                  contentEdge: true,
                  className: 'ui-list-row min-w-0',
                })}
                to={to}
                state={{ searchPlace: placeOfExcerpt(excerpt) }}
                onFocus={preloadNoteOnFocus}
                onPointerEnter={preloadNoteOnPointer}
              >
                <span className="line-clamp-2 min-w-0 flex-1 text-secondary text-muted">
                  <PlaceText excerpt={excerpt} />
                </span>
              </Link>
            </li>
          ))}
        </Stack>
      )}
      {hidden > 0 ? (
        <Inset padX={6}>
          <Button
            variant="ghost"
            size="compact"
            aria-label={`${morePlaces(hidden)} in ${name}`}
            onClick={() => setAll(true)}
          >
            {morePlaces(hidden)}
          </Button>
        </Inset>
      ) : null}
      {all && note.more ? (
        <Inset as="p" padX={6} className="text-secondary text-muted">
          Open the note to see the other places.
        </Inset>
      ) : null}
    </li>
  );
}

/** The values that complete the filter at the end of the query. */
function FilterRow({
  query,
  notes,
  workspaceId,
  onChoose,
}: {
  readonly query: string;
  readonly notes: readonly NoteSummary[];
  readonly workspaceId: string;
  readonly onChoose: (query: string) => void;
}): ReactNode {
  const { store } = useLocalStore();
  const accountId = useSession().account?.accountId ?? null;
  const { tags } = useTagsToType(query, store, accountId, workspaceId, notes);
  const choices = useMemo(
    () => filterChoices(query, notes, tags)?.choices ?? [],
    [query, notes, tags],
  );
  if (choices.length === 0) return null;
  return (
    <Inline wrap gap={2} role="group" aria-label="Complete the filter">
      {choices.map((choice) => (
        <Button
          key={choice.label}
          variant="secondary"
          size="compact"
          onClick={() => onChoose(choice.query)}
        >
          {choice.label}
        </Button>
      ))}
    </Inline>
  );
}

/** The text of the field, which the address follows after a pause. */
function useSearchOfAddress(workspaceId: string) {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const fromAddress = useMemo(() => searchOfHash(hash), [hash]);
  const [search, setSearch] = useState(fromAddress);
  const written = useRef(hash);
  // The palette, a bookmark or the back button can bring another search.
  useEffect(() => {
    if (written.current === hash) return;
    written.current = hash;
    setSearch(searchOfHash(hash));
  }, [hash]);
  const address = searchAddress(workspaceId, search);
  const write = useCallback((): void => {
    const at = address.indexOf('#');
    const next = at < 0 ? '' : address.slice(at);
    if (next === written.current) return;
    written.current = next;
    void navigate(address, { replace: true });
  }, [address, navigate]);
  useEffect(() => {
    const timer = window.setTimeout(write, addressDelayMs);
    return () => window.clearTimeout(timer);
  }, [write]);
  return { search, setSearch, address, write };
}

function SearchResults({ workspaceId }: { readonly workspaceId: string }) {
  useDocumentTitle(searchTitle);
  const { notes } = useFiles();
  const now = useNow();
  const fieldRef = useRef<HTMLInputElement>(null);
  const { search, setSearch, address, write } = useSearchOfAddress(workspaceId);
  const { query, sort } = search;
  const [longer, setLonger] = useState(keptLimit);
  const limit = longer?.address === address ? longer.limit : pageSize;
  const found = useNoteSearch({ query, sort, limit }, workspaceId, notes);
  const typed = query.trim() !== '';
  const keepOffset = useKeptOffset(address, typed && !found.pending);
  const changedAt = useMemo(
    () => new Map(notes.map((note) => [note.fileId, note.updatedAt])),
    [notes],
  );
  const [startsEmpty] = useState(!typed);
  const setQuery = (text: string): void => {
    setSearch({ query: text, sort });
  };
  const notice = found.pending
    ? ''
    : searchNotice({
        openFilter: openFilterHint(query, filterChoices(query, notes, [])),
        device: found.device,
        server: found.server,
        more: found.more,
      });
  const status = !typed
    ? ''
    : found.pending
      ? 'Searching...'
      : found.total === 0
        ? ''
        : noteCount(found.total);
  return (
    <Page>
      <Stack gap={4} as="div" ref={keepOffset}>
        <PageHeader title={searchTitle} />
        <Stack gap={2}>
          <div onBlur={write}>
            <TextField
              id="search-page-query"
              inputRef={fieldRef}
              inputType="search"
              label="Search notes"
              hideLabel
              placeholder="Search notes"
              autoFocus={startsEmpty && !isTouchInput()}
              describedBy="search-page-status"
              value={query}
              onChange={setQuery}
            />
          </div>
          <FilterRow
            query={query}
            notes={notes}
            workspaceId={workspaceId}
            onChoose={(next) => {
              setQuery(next);
              fieldRef.current?.focus();
            }}
          />
          <SegmentedControl label="Sort the notes">
            {sortNames.map(([value, name]) => (
              <Segment
                key={value}
                pressed={sort === value}
                onClick={() => setSearch({ query, sort: value })}
              >
                {name}
              </Segment>
            ))}
          </SegmentedControl>
          <p
            id="search-page-status"
            role="status"
            className="text-secondary text-muted"
          >
            {[status, notice].filter((text) => text !== '').join(' · ')}
          </p>
          {typed && !found.pending && found.device === 'failed' ? (
            <span>
              <Button variant="secondary" size="compact" onClick={found.retry}>
                Try again
              </Button>
            </span>
          ) : null}
        </Stack>
        {!typed ? (
          <EmptyState
            icon={<SearchIcon size={20} />}
            title="Search all your notes"
            description="Type words, a phrase in quotes, or a filter such as in:Projects or is:todo."
          />
        ) : found.notes.length > 0 ? (
          <Stack as="ul" gap={2} aria-label="Notes">
            {found.notes.map((note) => (
              <NoteResult
                key={note.fileId}
                note={note}
                to={`/w/${workspaceId}/notes/${note.fileId}`}
                updatedAt={changedAt.get(note.fileId) ?? null}
                now={now}
              />
            ))}
          </Stack>
        ) : found.pending ? (
          <LoadingState shape="list" rows={5} label="Searching" />
        ) : notice === '' ? (
          <EmptyState
            icon={<SearchIcon size={20} />}
            title="No notes match"
            description="Try fewer words, or take a filter out."
          />
        ) : null}
        {found.total > found.notes.length ? (
          <span>
            <Button
              variant="secondary"
              onClick={() => {
                keptLimit = { address, limit: limit + pageSize };
                setLonger(keptLimit);
              }}
            >
              Show more notes
            </Button>
          </span>
        ) : null}
      </Stack>
    </Page>
  );
}

export function SearchView(): ReactNode {
  const { workspaceId = '' } = useParams();
  return <SearchResults key={workspaceId} workspaceId={workspaceId} />;
}
