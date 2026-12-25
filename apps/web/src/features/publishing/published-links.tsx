import {
  Stack,
  Inline,
  Button,
  EmptyState,
  focusOutline,
  LinkIcon,
  ListRow,
  MetaFacts,
  LoadingState,
  Notice,
  Page,
  pageGroupLabelClassName,
  PageHeader,
  pageListClassName,
} from '@tidynotebook/ui';
/**
 * Published links: every read-only link of one workspace, with Revoke.
 *
 * The list is the audit surface of the feature. A person who has shared a note
 * needs one place that answers the question "what is open right now", and the
 * answer has to include "nothing", so the screen and its entry in the sidebar
 * stay there while the workspace holds no link.
 *
 * No entry of this screen holds a token. The create answer is the one answer
 * of the whole interface that carries one. A row can open the original inside
 * the workspace. The screen reports no reader count, because
 * the reader path counts nothing.
 *
 * Revoke acts at once and asks nothing. A person revokes a link because it
 * reached somebody it should not have reached, and a confirmation step would
 * slow down the one action that a person wants to be immediate. The step back
 * is to publish again, which costs one dialog.
 *
 * A row shows the name of what the link opens and the first two facts about
 * it. The rest go to the tooltip of the line, because a row states one name
 * and a small number of facts and never a joined sentence of four.
 *
 * Every rule of the rows lives in `publishing.ts` with its unit test. Every
 * server call is a generated operation.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Link, useParams } from 'react-router';
import {
  listPublishedLinks,
  revokePublishedLink,
  type PublishedLink,
} from '@tidynotebook/api-client';

import { problemMessage } from '../../app/problem-message.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { useNow } from '../../shell/now.ts';
import { useFiles } from '../../shell/files-context.ts';
import {
  folderLeftHint,
  linkFacts,
  linkTitle,
  noPasswordHint,
  notesInScope,
  openableLinkScope,
  shownLinkFacts,
  sortLinks,
} from './publishing.ts';
import { publishedLinksTitle } from './published-links-title.ts';

/** How far the read of the list got. */
type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed'; readonly message: string }
  | { readonly kind: 'ready'; readonly links: readonly PublishedLink[] };

/** The published links of one workspace. */
export function PublishedLinksView(): ReactNode {
  const params = useParams();
  const workspaceId =
    typeof params.workspaceId === 'string' ? params.workspaceId : null;
  useDocumentTitle(publishedLinksTitle);

  if (workspaceId === null)
    return (
      <Page>
        <PageHeader title={publishedLinksTitle} />
        <EmptyState
          icon={<LinkIcon size={20} />}
          title="This address names no workspace"
          description="Open your notes and select Published links in the sidebar."
        />
      </Page>
    );

  return <PublishedLinksList workspaceId={workspaceId} />;
}

/** The title, and what to do about the links that closed, if there are any. */
function LinksHeader({
  links,
}: {
  readonly links: readonly PublishedLink[];
}): ReactNode {
  const open = links.filter((link) => !link.takenDown);
  const hints = [
    open.some((link) => link.folderLeftAt !== null) ? folderLeftHint : '',
    open.some((link) => !link.passwordProtected) ? noPasswordHint : '',
  ].filter((hint) => hint !== '');
  return (
    <PageHeader
      title={publishedLinksTitle}
      description={hints.length > 0 ? hints.join(' ') : undefined}
    />
  );
}

/** The listing and the one action of the screen. */
function PublishedLinksList({
  workspaceId,
}: {
  readonly workspaceId: string;
}): ReactNode {
  const files = useFiles();
  const [state, setState] = useState<ListState>({ kind: 'loading' });
  const [generation, setGeneration] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');

  const reload = useCallback((): void => {
    setGeneration((value) => value + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setState({ kind: 'loading' });
    void listPublishedLinks({ path: { workspaceId } }).then((result) => {
      if (cancelled) return;
      if (result.error !== undefined || result.data === undefined) {
        setState({ kind: 'failed', message: problemMessage(result.error) });
        return;
      }
      setState({ kind: 'ready', links: result.data.links });
    });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, generation]);

  const now = useNow();
  const notes = files.notes;
  const rows = useMemo(
    () =>
      state.kind === 'ready'
        ? sortLinks(state.links, (link) => linkTitle(link.scope, notes))
        : [],
    [state, notes],
  );

  const revoke = (link: PublishedLink, name: string): void => {
    if (busy !== null) return;
    setBusy(link.publicationId);
    setNotice('');
    setFailure('');
    void (async (): Promise<void> => {
      const result = await revokePublishedLink({
        path: { workspaceId, publicationId: link.publicationId },
      });
      setBusy(null);
      if (result.error !== undefined || result.data === undefined) {
        setFailure(problemMessage(result.error));
        return;
      }
      setState((current) =>
        current.kind === 'ready'
          ? {
              kind: 'ready',
              links: current.links.filter(
                (entry) => entry.publicationId !== link.publicationId,
              ),
            }
          : current,
      );
      setNotice(`The link to ${name} is revoked. It opens nothing now.`);
    })();
  };

  return (
    <Page
      emptyState={
        state.kind === 'ready' && rows.length === 0 ? (
          <EmptyState
            icon={<LinkIcon size={20} />}
            title="No published links"
            description="Open a note or a folder and select Publish. You get one link that opens it with a password, for a person who has no account."
          />
        ) : null
      }
    >
      <LinksHeader links={rows} />
      <Stack
        gap={4}
        as="div"
        hidden={
          state.kind === 'ready' &&
          rows.length === 0 &&
          notice === '' &&
          failure === ''
        }
      >
        {notice === '' ? null : <Notice tone="success" message={notice} />}
        {failure === '' ? null : <Notice tone="problem" message={failure} />}
        {state.kind === 'loading' ? (
          <LoadingState shape="list" rows={3} label="Loading published links" />
        ) : state.kind === 'failed' ? (
          <Notice tone="problem" message={state.message}>
            <Button variant="secondary" size="compact" onClick={reload}>
              Try again
            </Button>
          </Notice>
        ) : rows.length === 0 ? null : (
          <section aria-labelledby="published-links-heading">
            <h2
              className={pageGroupLabelClassName()}
              id="published-links-heading"
            >
              Your links
            </h2>
            <ul className={pageListClassName()}>
              {rows.map((link) => {
                const name = linkTitle(link.scope, notes);
                const target = openableLinkScope(
                  link,
                  notes,
                  files.emptyFolders,
                  now,
                );
                const home = `/w/${workspaceId}`;
                const facts = linkFacts(
                  link,
                  notesInScope(link.scope, notes),
                  now,
                );
                return (
                  <ListRow
                    contentEdge
                    key={link.publicationId}
                    className="flex-wrap"
                  >
                    <span
                      className="inline-flex shrink-0 items-center text-muted"
                      aria-hidden="true"
                    >
                      <LinkIcon />
                    </span>
                    <div className="min-w-0 flex-1">
                      {target === null ? (
                        <p className="m-0 truncate text-body text-strong">
                          {name}
                        </p>
                      ) : (
                        <Link
                          to={
                            target.kind === 'note'
                              ? `${home}/notes/${target.fileId}`
                              : home
                          }
                          state={
                            target.kind === 'folder'
                              ? { revealFolder: target.path }
                              : undefined
                          }
                          className={`block truncate text-body text-accent underline ${focusOutline}`}
                          aria-label={
                            target.kind === 'note'
                              ? `Open note ${name}`
                              : `Show folder ${name}`
                          }
                        >
                          {name}
                        </Link>
                      )}
                      <MetaFacts facts={facts.slice(0, shownLinkFacts)} />
                    </div>
                    {link.takenDown ? null : (
                      <Inline
                        gap={2}
                        align="center"
                        as="div"
                        className="shrink-0"
                      >
                        <Button
                          variant="secondary"
                          size="compact"
                          disabled={busy !== null}
                          label={`Revoke the link to ${name}`}
                          onClick={() => revoke(link, name)}
                        >
                          Revoke
                        </Button>
                      </Inline>
                    )}
                  </ListRow>
                );
              })}
            </ul>
          </section>
        )}
      </Stack>
    </Page>
  );
}
