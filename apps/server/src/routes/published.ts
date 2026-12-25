import type { PublicFooterOptions } from '@tidynotebook/ui/public-footer';
/**
 * The reader path of a published link.
 *
 * This file imports no actor helper, so it holds no `Actor` and no write use
 * case compiles in it. Every operation it serves declares an empty security
 * requirement, so the identity hook of `plugins/register.ts` never runs for
 * one.
 *
 * Three addresses live here, and the reader carries its credentials in each of
 * them. The token is a path segment, the reading ticket is a query value, and
 * the note of a folder link is another. Nothing of the reader is a header and
 * nothing of the reader is a cookie.
 *
 * **The page always answers a page.** `getPublishedPage` gives one answer for
 * every state of a link: the note, the list of a folder, the password form, or
 * the one sentence. `routes/published-document.ts` writes that document and
 * this file decides which state it shows.
 *
 * **The two subresources keep the one refusal.** A picture cannot show a
 * sentence and the unlock answers a program, so both take
 * `PublishedLinkUnavailableError` for every cause.
 *
 * **The domain decides, this file serves.** `readPublishedPage` and
 * `resolvePublishedAttachment` of `packages/core` hold every rule about what a
 * link opens. This file digests the secrets of the address, renders the note
 * through the one sanitized renderer, builds the addresses of the page, and
 * writes the headers of the page.
 *
 * **A month has a limit.** Past the published transfer limit of the owner of
 * the workspace, or past the cap of the installation, a link answers the
 * one document of a link that opens nothing, and its pictures the one
 * refusal, until the next month in UTC. Past the object read cap, a page
 * shows each picture as its words and a picture answers the refusal. Each
 * answer names the owner whose bytes it sends.
 *
 * **One file is the one script.** A note that holds a diagram, a code block,
 * or inline math names the script of a published page. Its content policy names
 * that file, and for a diagram the frame document, by their exact address on
 * the host of the request. Every other page keeps the policy that refuses every
 * script.
 */
import type { FastifyRequest } from 'fastify';
import {
  isReportReason,
  linkRefusalCause,
  readPublishedPage,
  reportNote,
  reportReasons,
  resolvePublishedAttachment,
  type PasswordHasher,
  type PublicationScope,
  type PublicationStore,
  type PublishedAttachmentReference,
  type PublishedNote,
  type PublishedPage,
  type PublishedUsage,
  type ReaderRefusalCause,
  type SecretDigest,
} from '@tidynotebook/core';
import {
  codeBlockClass,
  convertWikiLinks,
  renderMarkdown,
  wikiLinkResolver,
  type NoteTarget,
} from '@tidynotebook/markdown';
import type {
  AttachmentStore,
  PublicationReport,
  PublicationUnlockAttempt,
  PublicationUnlockResult,
} from '@tidynotebook/storage-server';
import { PublishedLinkUnavailableError } from '../plugins/problem.ts';
import {
  publishedScriptContentPolicy,
  publishedDocumentHeaders,
  publishedDocumentHeadersWith,
  type PublishedPageAssets,
} from '../plugins/security-headers.ts';
import {
  noContent,
  type HandlerMap,
  type HandlerResult,
} from '../plugins/register.ts';
import {
  contentDisposition,
  dispositionKind,
  downloadName,
} from '../plugins/content-disposition.ts';
import {
  publishedDocument,
  readableNoteName,
  type PublishedPageView,
} from './published-document.ts';
import { cleanedPicture, type PictureFault } from './cleaned-picture.ts';
import { readOptionalText, readText } from './files.ts';
import {
  createRenderCache,
  publishedRenderCacheBounds,
  publishedRenderKey,
} from './published-render-cache.ts';
import { newPublishedSecret } from '../auth/publication-secrets.ts';

/** What the reader path needs from the composition. */
export type PublishedDependencies = {
  /** The read-only store of the reader path. */
  readonly store: PublicationStore;
  /** The first write of the boundary: a password becomes a reading ticket. */
  readonly unlock: (
    attempt: PublicationUnlockAttempt,
  ) => Promise<PublicationUnlockResult>;
  /** The second write of the boundary: one report. */
  readonly report: (report: PublicationReport) => Promise<void>;
  /**
   * The sealed full address of the link of one token, which a report keeps
   * so that an administrator can open the link.
   */
  readonly sealLink: (token: string) => string;
  /** The bytes of an attachment revision. */
  readonly attachments: Pick<
    AttachmentStore,
    'readPublishedAttachmentRevision'
  >;
  /** The digest rule of a token and of a ticket. */
  readonly secrets: SecretDigest;
  /** The password rule of a link. */
  readonly hasher: PasswordHasher;
  /** The stylesheets of the built application document. */
  readonly stylesheets: () => readonly string[];
  readonly footer?: () => Promise<PublicFooterOptions>;
  /**
   * The script of a published page and the diagram frame document of the
   * build, or `null` when the build holds none. It is read only for a note that
   * holds a diagram, a code block, or inline math.
   */
  readonly pageScript: () => PublishedPageAssets | null;
  /**
   * The link preview of the installation, or `null` when the build holds no
   * card. It is the same for every view.
   */
  readonly linkPreview?: string | null;
  /**
   * The renderer of a note, `renderMarkdown` unless a test counts its calls.
   * The handlers keep each body that it gives in a bounded cache.
   */
  readonly render?: typeof renderMarkdown;
  /** The instant of one request. */
  readonly clock: () => number;
  /** Where the cause of a refusal goes, for the operator only. */
  readonly recordRefusal: (cause: ReaderRefusalCause) => void;
  /** Counts the pictures that the cleaner cannot read to their end. */
  readonly recordPictureFault: (fault: PictureFault) => void;
  /** The limits of each month of the owner of a link. */
  readonly usage: {
    /** The owner of a workspace and what its limits close now. */
    readonly state: (workspaceId: string) => Promise<PublishedUsage>;
    /** Names the account that the bytes of one answer count for. */
    readonly charge: (
      request: FastifyRequest,
      accountId: string | null,
    ) => void;
  };
};

/** The placeholder of a diagram, as `renderMarkdown` writes it. */
const diagramPlaceholder = /<pre data-diagram="mermaid"[\s>]/;

/** The figure of a code block, as `renderMarkdown` writes it. */
const codeBlockFigure = `<figure class="${codeBlockClass}">`;
const inlineMathSpan = '<span class="notes-math notes-math-inline"';

/** The script of one page, with its policy. */
type ScriptPage = { readonly script: string; readonly policy: string };

/**
 * The script of one page and its content policy, or `null`.
 *
 * A note gets the script if its sanitized body holds a diagram placeholder,
 * a code block, or inline math. Only a diagram brings the frame into the policy. The
 * renderer is the one producer of both, because an author writes no class
 * and no data attribute, so the text of an author cannot ask for the script.
 * A build with no script, and a host that a policy cannot name, answer
 * `null`, and the page shows the source of each diagram and each block with
 * no copy action.
 */
function pageScriptOf(
  view: PublishedPageView,
  host: string | undefined,
  pageScript: () => PublishedPageAssets | null,
): ScriptPage | null {
  if (view.kind !== 'note') return null;
  const frames = diagramPlaceholder.test(view.body);
  if (
    !frames &&
    !view.body.includes(codeBlockFigure) &&
    !view.body.includes(inlineMathSpan)
  )
    return null;
  // The files of the build are read only for a note that needs the script.
  const assets = pageScript();
  if (assets === null) return null;
  const policy = publishedScriptContentPolicy(host, assets, frames);
  return policy === null ? null : { script: assets.script, policy };
}

/** The name of a download whose stored path holds none. */
const fallbackAttachmentName = 'image';

/** One query value of a request, or `null`. */
function queryValue(request: { readonly query: unknown }, name: string) {
  return readOptionalText(request.query, name);
}

/**
 * The address of one state of this link.
 *
 * Every address that the page writes comes from here, so the ticket travels
 * with every one of them and no page can forget it. A reader that holds no
 * ticket writes none, so the page that asks for the password holds none.
 */
function pageAddress(
  token: string,
  ticket: string | null,
  note: string | null,
): string {
  return `/published/${encodeURIComponent(token)}${addressQuery(ticket, note)}`;
}

function addressQuery(ticket: string | null, note: string | null): string {
  const query = new URLSearchParams();
  if (note !== null) query.set('note', note);
  if (ticket !== null) query.set('ticket', ticket);
  const text = query.toString();
  return text === '' ? '' : `?${text}`;
}

/** The address of the report page of this link, or of one state of it. */
function reportAddress(
  token: string,
  ticket: string | null = null,
  note: string | null = null,
): string {
  return `/published/${encodeURIComponent(token)}/report${addressQuery(ticket, note)}`;
}

/** The address of one picture of one note of this link. */
function attachmentAddress(
  token: string,
  ticket: string | null,
  fileId: string,
  revisionId: string,
): string {
  const base = `/published/${encodeURIComponent(token)}/attachments/${encodeURIComponent(fileId)}/${encodeURIComponent(revisionId)}`;
  return ticket === null
    ? base
    : `${base}?ticket=${encodeURIComponent(ticket)}`;
}

/**
 * The note of the page that a link between two notes names, or `null`.
 *
 * A link by identifier names the note directly. A portable link names a stored
 * path, so the note of that path is looked up in the notes that this link
 * opens. A note that the link does not open answers `null`, and the renderer
 * then keeps the words of the link and drops its address.
 */
function noteOfTarget(
  notes: readonly PublishedNote[],
  target: NoteTarget,
): PublishedNote | null {
  if (target.id !== null)
    return notes.find((note) => note.fileId === target.id) ?? null;
  if (target.path !== null)
    return notes.find((note) => note.path === target.path) ?? null;
  return null;
}

/** Renders one note of a page into sanitized HTML with its own addresses. */
function renderPublishedNote(
  page: Extract<PublishedPage, { kind: 'note' }>,
  token: string,
  ticket: string | null,
  render: typeof renderMarkdown,
): Promise<string> {
  const revisions = new Map<string, string>(
    page.attachments.map((entry: PublishedAttachmentReference) => [
      entry.reference,
      entry.revisionId,
    ]),
  );
  const { text } = convertWikiLinks(
    page.note.text,
    page.note.path,
    wikiLinkResolver(page.notes.map((note) => note.path)),
    true,
  );
  return render(text, {
    sourcePath: page.note.path,
    withoutProperties: true,
    attachmentHref: (reference) => {
      const revisionId = revisions.get(reference);
      // A reference that the current head does not name has no address here,
      // so the picture becomes its own words instead of a broken address.
      return revisionId === undefined
        ? null
        : attachmentAddress(token, ticket, page.note.fileId, revisionId);
    },
    noteHref: (target) => {
      const note = noteOfTarget(page.notes, target);
      return note === null
        ? null
        : `${pageAddress(token, ticket, note.fileId)}${target.fragment}`;
    },
  });
}

/** Renders the body of one note page, or answers the body that it kept. */
type NoteRenderer = (
  page: Extract<PublishedPage, { kind: 'note' }>,
  token: string,
  ticket: string | null,
) => Promise<string>;

/** The folder of a note below the folder of its link, or `null`. */
function folderBelow(scope: PublicationScope, path: string): string | null {
  const start = scope.kind === 'folder' ? scope.path.length + 1 : 0;
  const end = path.lastIndexOf('/');
  return end > start ? path.slice(start, end) : null;
}

/** Turns what the domain answered into what the document shows. */
async function viewOf(
  page: PublishedPage,
  token: string,
  ticket: string | null,
  renderNote: NoteRenderer,
): Promise<PublishedPageView> {
  if (page.kind === 'unavailable') return { kind: 'unavailable' };
  if (page.kind === 'locked') return { kind: 'locked' };
  if (page.kind === 'list')
    return {
      kind: 'list',
      notes: page.notes.map((note) => ({
        name: readableNoteName(note.path),
        folder: folderBelow(page.link.scope, note.path),
        href: pageAddress(token, ticket, note.fileId),
      })),
    };
  const body = await renderNote(page, token, ticket);
  return {
    kind: 'note',
    name: /^\s*<h[1-6]\b/.test(body) ? null : readableNoteName(page.note.path),
    body,
    // A link over one note has one page, so it offers no list to return to.
    listHref:
      page.link.scope.kind === 'folder'
        ? pageAddress(token, ticket, null)
        : null,
  };
}

/**
 * The handlers of the report form and of its answer.
 *
 * A link that opens nothing answers the unavailable page here too, so the two
 * addresses of a link say one thing.
 */
function reportHandlers(
  parts: PublishedDependencies,
): Pick<HandlerMap, 'getReportPage' | 'reportPublishedLink'> {
  const isLive = (token: string): Promise<boolean> =>
    parts.store.read(async (reader) => {
      const link = await reader.linkByTokenDigest(parts.secrets.digest(token));
      const cause =
        link === null ? 'unknown' : linkRefusalCause(link, parts.clock());
      if (cause !== null) parts.recordRefusal(cause);
      return cause === null;
    });
  const answer = (
    token: string,
    view: PublishedPageView,
    backHref?: string,
  ): HandlerResult => ({
    status: 200,
    mediaType: 'text/html',
    body: publishedDocument({
      view,
      stylesheets: parts.stylesheets(),
      linkPreview: parts.linkPreview ?? null,
      formAction: reportAddress(token),
      ...(backHref === undefined ? {} : { reportBackHref: backHref }),
    }),
    headers: publishedDocumentHeaders,
  });
  return {
    getReportPage: async (request): Promise<HandlerResult> => {
      const token = readText(request.params, 'token');
      return answer(
        token,
        (await isLive(token))
          ? { kind: 'report', reasons: reportReasons }
          : { kind: 'unavailable' },
        pageAddress(
          token,
          queryValue(request, 'ticket'),
          queryValue(request, 'note'),
        ),
      );
    },

    reportPublishedLink: async (request): Promise<HandlerResult> => {
      const token = readText(request.params, 'token');
      if (!(await isLive(token))) return answer(token, { kind: 'unavailable' });
      const reason = readText(request.body, 'reason');
      // The contract names the reasons, and the core names them again, so a
      // reason that is not one of them stores nothing.
      if (isReportReason(reason))
        await parts.report({
          tokenDigest: parts.secrets.digest(token),
          reason,
          note: reportNote(readOptionalText(request.body, 'note')),
          sealedAddress: parts.sealLink(token),
        });
      return answer(token, { kind: 'reported' });
    },
  };
}

/** Builds the handlers of the reader path. */
export function createPublishedHandlers(
  dependencies?: PublishedDependencies,
): HandlerMap {
  if (dependencies === undefined) return refusingHandlers();
  const parts = dependencies;
  // A public link must not render its note again for each request, so each
  // body is kept by everything that decides it (`published-render-cache.ts`).
  const bodies = createRenderCache(publishedRenderCacheBounds);
  const render = parts.render ?? renderMarkdown;
  const renderNote: NoteRenderer = (page, token, ticket) =>
    bodies.body(
      publishedRenderKey({
        fileId: page.note.fileId,
        revisionId: page.note.headRevisionId,
        path: page.note.path,
        token,
        ticket,
        notes: page.notes.map((note) => [note.fileId, note.path] as const),
        attachments: page.attachments.map(
          (entry) => [entry.reference, entry.revisionId] as const,
        ),
      }),
      () => renderPublishedNote(page, token, ticket, render),
    );

  /** The document answer of one state of a link. */
  const answerPage = async (
    view: PublishedPageView,
    token: string,
    ticket: string | null,
    note: string | null,
    host: string | undefined,
    accessFailed = false,
  ): Promise<HandlerResult> => {
    const scripted = pageScriptOf(view, host, parts.pageScript);
    let footer: PublicFooterOptions | undefined;
    if (
      (view.kind === 'note' || view.kind === 'list') &&
      parts.footer !== undefined
    ) {
      try {
        footer = await parts.footer();
      } catch {
        // Optional footer settings must not hide a readable publication.
        footer = undefined;
      }
    }
    return {
      status: 200,
      mediaType: 'text/html',
      body: publishedDocument({
        view,
        ...(footer === undefined ? {} : { footer }),
        stylesheets: parts.stylesheets(),
        linkPreview: parts.linkPreview ?? null,
        // The form returns to the address that the reader is on, so an unlock
        // of a folder link opens the note that the reader asked for.
        formAction: pageAddress(token, null, note),
        accessFailed,
        reportHref: reportAddress(token, ticket, note),
        pageScript: scripted?.script ?? null,
      }),
      headers:
        scripted === null
          ? publishedDocumentHeaders
          : publishedDocumentHeadersWith(scripted.policy),
    };
  };

  /**
   * The page as the limits of the month of its owner let it show. A link past
   * the published transfer limit opens nothing, and a note past the object read
   * cap shows each picture as its words.
   */
  const limitPage = async (
    request: FastifyRequest,
    page: PublishedPage,
  ): Promise<PublishedPage> => {
    if (page.kind !== 'list' && page.kind !== 'note') return page;
    const usage = await parts.usage.state(page.link.workspaceId);
    parts.usage.charge(request, usage.accountId);
    if (usage.state.publishedPagesClosed) {
      parts.recordRefusal('monthly_limit');
      return { kind: 'unavailable' };
    }
    return page.kind === 'note' && usage.state.imagesPaused
      ? { ...page, attachments: [] }
      : page;
  };

  /** The state of one address, as one read of the domain answers it. */
  const readPage = (
    token: string,
    ticket: string | null,
    note: string | null,
  ): Promise<PublishedPage> =>
    readPublishedPage(
      {
        store: parts.store,
        clock: parts.clock,
        refusals: { record: parts.recordRefusal },
      },
      {
        tokenDigest: parts.secrets.digest(token),
        ticketDigest: ticket === null ? null : parts.secrets.digest(ticket),
      },
      note,
    );

  return {
    ...reportHandlers(parts),

    getPublishedPage: async (request): Promise<HandlerResult> => {
      const token = readText(request.params, 'token');
      const ticket = queryValue(request, 'ticket');
      const note = queryValue(request, 'note');
      const page = await limitPage(
        request,
        await readPage(token, ticket, note),
      );
      return answerPage(
        await viewOf(page, token, ticket, renderNote),
        token,
        ticket,
        note,
        request.headers.host,
      );
    },

    openPublishedPage: async (request): Promise<HandlerResult> => {
      const token = readText(request.params, 'token');
      const note = queryValue(request, 'note');
      const password = readText(request.body, 'password');
      const ticket = newPublishedSecret();
      const unlocked = await parts.unlock({
        tokenDigest: parts.secrets.digest(token),
        ticketDigest: parts.secrets.digest(ticket),
        now: new Date(parts.clock()),
        verify: (digest) => parts.hasher.verify(digest, password),
      });
      if (!unlocked.ok) {
        parts.recordRefusal(unlocked.cause);
        const page = await limitPage(
          request,
          await readPage(token, null, note),
        );
        return answerPage(
          await viewOf(page, token, null, renderNote),
          token,
          null,
          note,
          request.headers.host,
          true,
        );
      }
      // The page itself is the answer to a read, so Back and Reload of the
      // browser do not send the password again.
      return {
        ...noContent(303),
        headers: [
          ['location', pageAddress(token, ticket, note)],
          ...publishedDocumentHeaders,
        ],
      };
    },

    unlockPublishedLink: async (request): Promise<HandlerResult> => {
      const token = readText(request.params, 'token');
      const password = readText(request.body, 'password');
      const ticket = newPublishedSecret();
      const unlocked = await parts.unlock({
        tokenDigest: parts.secrets.digest(token),
        ticketDigest: parts.secrets.digest(ticket),
        now: new Date(parts.clock()),
        verify: (digest) => parts.hasher.verify(digest, password),
      });
      if (!unlocked.ok) {
        parts.recordRefusal(unlocked.cause);
        throw new PublishedLinkUnavailableError();
      }
      return {
        status: 200,
        mediaType: 'application/json',
        body: { ticket, expiresAt: unlocked.ticket.expiresAt },
      };
    },

    getPublishedAttachment: async (request, reply): Promise<HandlerResult> => {
      const token = readText(request.params, 'token');
      const fileId = readText(request.params, 'fileId');
      const revisionId = readText(request.params, 'revisionId');
      const ticket = queryValue(request, 'ticket');
      const tokenDigest = parts.secrets.digest(token);
      const allowed = await resolvePublishedAttachment(
        {
          store: parts.store,
          clock: parts.clock,
          refusals: { record: parts.recordRefusal },
        },
        {
          tokenDigest,
          ticketDigest: ticket === null ? null : parts.secrets.digest(ticket),
        },
        { fileId, revisionId },
      );
      // The domain proved the token, the note in scope and the reference. The
      // store proves the token again before it reads a byte, so no caller of
      // it can widen the read by naming another workspace.
      if (!allowed.ok) throw new PublishedLinkUnavailableError();
      // A picture past a limit of the month takes the one refusal too.
      const usage = await parts.usage.state(allowed.value.link.workspaceId);
      parts.usage.charge(request, usage.accountId);
      if (usage.state.publishedPagesClosed || usage.state.imagesPaused) {
        parts.recordRefusal('monthly_limit');
        throw new PublishedLinkUnavailableError();
      }
      const bytes = await parts.attachments.readPublishedAttachmentRevision(
        tokenDigest,
        allowed.value.link.workspaceId,
        allowed.value.revisionId,
      );
      if (bytes === null) throw new PublishedLinkUnavailableError();
      reply.header('content-length', String(bytes.size));
      // The bytes differ from the stored ones, so the tag does too.
      reply.header('etag', `"${bytes.revisionId}-clean"`);
      return {
        status: 200,
        mediaType: bytes.mediaType,
        body: cleanedPicture(bytes.stream, parts.recordPictureFault),
        headers: [
          [
            'content-disposition',
            contentDisposition({
              kind: dispositionKind(bytes.mediaType),
              name: downloadName(bytes.path),
              fallback: fallbackAttachmentName,
            }),
          ],
          // A picture of a published note sits behind the same secret address
          // as its note, so no shared cache keeps it either.
          ['cache-control', 'private, no-store'],
          ['referrer-policy', 'no-referrer'],
        ],
      };
    },
  };
}

/**
 * The handlers of a deployment that was built without a publication store.
 *
 * A test that checks the service operations leaves the store out. The page
 * then answers the one document of a link that opens nothing, because every
 * token is unknown in such a build, and the two subresources refuse.
 */
function refusingHandlers(): HandlerMap {
  const refuse = (): Promise<HandlerResult> =>
    Promise.reject(new PublishedLinkUnavailableError());
  const page = (): Promise<HandlerResult> =>
    Promise.resolve({
      status: 200,
      mediaType: 'text/html',
      body: publishedDocument({
        view: { kind: 'unavailable' },
        stylesheets: [],
        formAction: '/published/',
      }),
      headers: publishedDocumentHeaders,
    });
  return {
    getPublishedPage: page,
    openPublishedPage: page,
    getReportPage: page,
    reportPublishedLink: page,
    unlockPublishedLink: refuse,
    getPublishedAttachment: refuse,
  };
}
