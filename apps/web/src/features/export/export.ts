/**
 * Downloads of exported Markdown.
 *
 * A browser saves a file in one way only: an anchor that points at a local
 * object URL and is clicked. The bytes therefore come from the generated
 * operation, become a blob URL, and the URL is revoked as soon as the click
 * is handed to the browser. No request URL is built here.
 *
 * The download name comes from the answer. The server states it in the
 * content disposition, which is the one place that knows the stored path.
 */
import { counted, type ImportResult } from '../../lib/import-result.ts';
import { mustShow } from '../../app/shown-account.ts';
import { readAllWorkspaces } from '../../lib/workspace-pages.ts';
import {
  abortWorkspaceImport,
  completeWorkspaceImport,
  exportNote,
  getAccount,
  exportWorkspaceAddress,
  failedStatus,
  inspectWorkspaceExport,
  sendWorkspaceImportPart,
  startWorkspaceImport,
} from '@tidynotebook/api-client';
import {
  importPartRanges,
  maxArchiveBytes,
  maxArchiveEntries,
  productName,
} from '@tidynotebook/core';

/** The byte bound of one archive, in whole MiB, as a person reads it. */
const archiveMiB = Math.floor(maxArchiveBytes / (1024 * 1024));

/** The problem code of a failed generated call, or an empty string. */
function problemCode(error: unknown): string {
  if (error === null || typeof error !== 'object') return '';
  const code: unknown = Object.fromEntries(Object.entries(error))['code'];
  return typeof code === 'string' ? code : '';
}

/** The message of an archive job that waits for another one, or `null`. */
function archiveJobMessage(code: string): string | null {
  if (code === 'archive_job_running')
    return 'An import or an export of your account runs now. Wait until it ends, then try again.';
  if (code === 'archive_jobs_busy')
    return 'The server runs as many imports and exports as it can now. Try again in a minute.';
  return null;
}

/** The detail of a problem, which states the counts of an import. */
function problemDetail(error: unknown): string {
  if (error === null || typeof error !== 'object') return '';
  const detail: unknown = Object.fromEntries(Object.entries(error))['detail'];
  return typeof detail === 'string' ? detail : '';
}

const unreachable =
  'The server could not be reached. Connect to the network and try again.';

/** The message of a refused download. */
export function downloadRefusalMessage(error: unknown): string {
  const code = problemCode(error);
  if (code === 'not_found') return 'This note is not on the server any more.';
  if (code === 'unauthenticated')
    return 'Sign in again to download your notes.';
  // The limit holds until the next month in UTC.
  if (code === 'download_limit')
    return 'The download limit of this month is used. Downloads start again next month. You can still write and save notes.';
  // Issue 243. The export refuses a workspace past the bounds that the import
  // reads too, so every zip file that it writes comes back.
  if (code === 'export_too_large')
    return `This workspace holds more than one zip file can take: ${String(maxArchiveEntries)} files or ${String(archiveMiB)} MiB. Move some notes to another workspace, then export each workspace.`;
  const busy = archiveJobMessage(code);
  if (busy !== null) return busy;
  return 'The download did not start. Try again.';
}

/** The error of a refused download. */
function refuse(error: unknown): Error {
  return new Error(downloadRefusalMessage(error));
}

/**
 * The message of each refusal of an import that a person can act on.
 *
 * Each problem code of the import has its own sentence, so the person reads
 * the real cause and the next step (issue 243). A code that is not here gets
 * the general sentence.
 */
const importRefusals: Readonly<Record<string, string>> = {
  path_conflict:
    'A note or an image in this workspace has the same name as a file of this import. Look at the choices, then import again.',
  unauthenticated: 'Sign in again to import your notes.',
  payload_too_large:
    'These files are too large for one import. Import one folder at a time.',
  archive_too_many_files: `One import can have ${String(maxArchiveEntries)} files. Import one folder at a time.`,
  archive_too_large: `A file is larger than ${productName} can take, or all the files together are. Leave out the large files or import one folder at a time.`,
  archive_invalid: `${productName} cannot read these files. Import them again.`,
  unsupported_media_type:
    'An import can have only Markdown files and images. Leave out the other files and import again.',
  invalid_content:
    'The server cannot read one of these files. An image can be damaged. Import fewer files at a time to find it.',
  storage_full:
    'The server has no room for these files now. Try again later, or ask the administrator for more room.',
  storage_unavailable:
    'The server storage is temporarily unavailable. Try the import again.',
  import_commit_unknown:
    'The server could not confirm which files were saved. Check the workspace before you import again.',
  // The cap holds until the next month in UTC.
  storage_busy:
    'The file storage of this server is busy this month. Imports start again next month. You can still write and save notes.',
  quota_exceeded:
    'Your account has no room for these files. Delete some notes or images, then import again.',
  unrenderable_note:
    'A note of this import cannot be read as Markdown. Change the note, then import again.',
  // The zip file goes up in parts. A part that stops, and an import that the
  // server no longer holds, both ask for the whole file.
  request_timeout:
    'The files stopped on their way to the server. Check the connection, then import again.',
  not_found: 'The server no longer holds this import. Import the files again.',
};

function importReason(error: unknown): unknown {
  return error !== null && typeof error === 'object' && 'reason' in error
    ? error.reason
    : undefined;
}

/** The message of a refused import. */
export function importRefusalMessage(error: unknown): string {
  const code = problemCode(error);
  const retained = importReason(error) === 'import_retained';
  // The server states how many files came in, or which note it refused and
  // why, which only it knows.
  if (
    (code === 'import_incomplete' ||
      code === 'import_commit_unknown' ||
      code === 'unrenderable_note' ||
      code === 'invalid_content' ||
      (code === 'storage_unavailable' && retained)) &&
    problemDetail(error) !== ''
  )
    return problemDetail(error);
  return (
    archiveJobMessage(code) ??
    importRefusals[code] ??
    'The import did not finish. Check the files and try again.'
  );
}

/**
 * The sentence that a screen shows for a failed download or import.
 *
 * Each function of this module refuses with an `Error` whose message is the
 * sentence of the cause. The general problem text of the application reads a
 * problem code, and an `Error` has none, so it named a lost connection for
 * every refusal (issue 243). A screen reads the sentence here instead.
 */
export function transferFailureMessage(failure: unknown): string {
  return failure instanceof Error && failure.message !== ''
    ? failure.message
    : 'The request did not finish. Try again.';
}

/** Why one step of an import failed. An answer that nobody can read has no code. */
function importStepMessage({ error, response }: ImportAnswer): string {
  return failedStatus(response) === 0
    ? unreachable
    : importRefusalMessage(error);
}

/** The error of a refused import. */
function refuseImport(answer: ImportAnswer): Error {
  return new Error(importStepMessage(answer));
}

/**
 * The download name that the answer states, or the given fallback.
 *
 * The header carries the name twice: once in ASCII between quotes and once
 * percent encoded as UTF-8. The encoded form is preferred, because it is the
 * one that keeps every character of the name.
 */
export function downloadName(
  disposition: string | null,
  fallback: string,
): string {
  if (disposition === null) return fallback;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  if (encoded !== undefined) {
    try {
      const name = decodeURIComponent(encoded.trim());
      if (name !== '') return name;
    } catch {
      // A header this client cannot read falls back to the quoted form.
    }
  }
  const quoted = /filename="([^"]*)"/i.exec(disposition)?.[1];
  return quoted === undefined || quoted === '' ? fallback : quoted;
}

/**
 * The answer as a blob.
 *
 * The generated client parses an answer by its media type: a zip arrives as a
 * blob, and Markdown arrives as text. Both are saved the same way, so the
 * text form is wrapped here.
 */
function asBlob(data: unknown, mediaType: string): Blob {
  if (data instanceof Blob) return data;
  return new Blob([typeof data === 'string' ? data : ''], {
    type: mediaType,
  });
}

/** How long the bytes of a saved file stay for the browser. */
const savedFileMs = 60_000;

/** Hands one blob to the browser as a saved file. */
export function save(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Safari on an iPhone reads the bytes only after the person agrees.
  setTimeout(() => URL.revokeObjectURL(url), savedFileMs);
}

/** Saves one note as a Markdown file on this device. */
export async function downloadNote(
  workspaceId: string,
  fileId: string,
): Promise<void> {
  const answer = await exportNote({ path: { workspaceId, fileId } });
  if (answer.response === undefined) throw new Error(unreachable);
  if (answer.error !== undefined || answer.data === undefined)
    throw refuse(answer.error);
  save(
    asBlob(answer.data, 'text/markdown'),
    downloadName(
      answer.response?.headers.get('content-disposition') ?? null,
      'note.md',
    ),
  );
}

/**
 * The message of an export that its check refused, by the status alone.
 *
 * The check is a HEAD, whose answer has no body, so the status names the
 * cause.
 */
export function exportCheckMessage(status: number): string {
  if (status === 401) return 'Sign in again to download your notes.';
  if (status === 403)
    return 'Your role in this workspace does not allow an export.';
  if (status === 404) return 'This workspace is not on the server any more.';
  if (status === 422)
    return downloadRefusalMessage({ code: 'export_too_large' });
  if (status === 429)
    return downloadRefusalMessage({ code: 'archive_job_running' });
  if (status === 0) return unreachable;
  return 'The download did not start. Try again.';
}

/** Download an archive for each workspace the account owns, even when locked. */
export async function downloadOwnedWorkspaces(): Promise<void> {
  const listed = await readAllWorkspaces();
  for (const workspace of listed.data?.workspaces ?? [])
    if (workspace.role === 'owner') await downloadAll(workspace.workspaceId);
}

/** A download that the browser saves by itself, so no page sees its end. */
export type StartedDownload = {
  readonly next: string | null;
  /** The pictures that the server cannot find, which the zip file names. */
  readonly missingPictures: number;
};

/** What an archive without some pictures needs to say, or an empty text. */
export function missingPicturesMessage(count: number, isPart: boolean): string {
  if (count === 0) return '';
  return `${counted(count, 'picture is', 'pictures are')} not on the server. ${isPart ? 'This part has all its notes' : 'The zip file has all notes'} and ${count === 1 ? 'the name of this picture' : 'a list of these pictures'}.`;
}

/**
 * Saves every live note of the workspace as one zip archive.
 *
 * The browser reads the export address itself, so it saves the archive to
 * the disk of the device as it arrives, in every browser and at any size. The
 * address comes from the generated builder, so no code here writes it. The
 * check plans the archive without streaming it, so a refusal reaches the person
 * as a sentence instead of a failed download.
 */
export async function downloadAll(
  workspaceId: string,
  part?: string,
): Promise<StartedDownload> {
  const checked = await inspectWorkspaceExport({
    path: { workspaceId },
    ...(part === undefined ? {} : { query: { part } }),
  });
  const status = checked.response?.status ?? 0;
  if (checked.error !== undefined || status !== 200) {
    const cause = exportCheckCause(
      status,
      checked.response?.headers.get(usageLimitHeader) ?? null,
    );
    if (cause === 'downloads' || (cause === 'ask' && (await downloadsPaused())))
      throw new Error(downloadRefusalMessage({ code: 'download_limit' }));
    throw new Error(exportCheckMessage(status));
  }
  const checkedPart =
    checked.response?.headers.get('notesapp-export-part') ?? part;
  const anchor = document.createElement('a');
  anchor.href = exportWorkspaceAddress(
    { workspaceId },
    checkedPart === undefined ? undefined : { part: checkedPart },
  );
  // An empty name keeps the name that the answer states.
  anchor.download = '';
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  const headers = checked.response?.headers;
  return {
    next: headers?.get('notesapp-next-export-part') ?? null,
    missingPictures: Number(headers?.get('notesapp-missing-pictures') ?? 0),
  };
}

/** The header that names the limit of the month of a refusal. */
export const usageLimitHeader = 'notesapp-limit';

/**
 * What a refused check of an export says about its cause.
 *
 * A 429 is an archive job that runs or the download limit of the month. The
 * answer of a check is a HEAD with no body, so the server names the limit in a
 * header: `downloads` is the download limit, and no header is a job that runs.
 * A server that names no limit, for example behind a proxy that drops the
 * header, answers `ask`, and the account then states whether its downloads
 * wait.
 */
export function exportCheckCause(
  status: number,
  limit: string | null,
): 'downloads' | 'ask' | 'status' {
  if (status !== 429) return 'status';
  if (limit === 'downloads') return 'downloads';
  return limit === null ? 'ask' : 'status';
}

/** Whether the account reads that its downloads wait for the next month. */
async function downloadsPaused(): Promise<boolean> {
  try {
    const account = await getAccount();
    return account.data?.month.downloadsPaused === true;
  } catch {
    return false;
  }
}

/**
 * The waits before each new try of a completion that a busy server refused.
 *
 * The server keeps the upload when it is busy or storage is temporarily
 * unavailable before the first write, so the import tries again a few times
 * before it gives up, and a short wait never costs the person the upload of
 * a large zip file.
 */
export const completionRetryDelaysMs: readonly number[] = [
  5_000, 10_000, 20_000,
];

type ImportAnswer = {
  readonly error?: unknown;
  readonly response?: Response;
};

type ImportStep = 'start' | 'part' | 'complete' | 'delete';
type ImportAction =
  | 'accepted'
  | 'keep-previous'
  | 'clear-previous'
  | 'retry'
  | 'offer-retry'
  | 'delete'
  | 'clear-retry'
  | 'show-error';
type ImportResponseRule = readonly [
  matches: (answer: ImportAnswer) => boolean,
  state: 'open' | 'closed' | 'previous-open' | 'previous-closed' | 'unknown',
  action: ImportAction,
];

const accepted = ({ error }: ImportAnswer) => error === undefined;
const otherwise = () => true;
const missing = ({ error }: ImportAnswer) => problemCode(error) === 'not_found';
const statusIs =
  (...statuses: readonly number[]) =>
  ({ response }: ImportAnswer) =>
    response !== undefined && statuses.includes(response.status);
const unconfirmed = ({ response }: ImportAnswer) =>
  response === undefined || response.status < 400 || response.status >= 500;

const importResponseRules: Record<ImportStep, readonly ImportResponseRule[]> = {
  start: [
    [accepted, 'open', 'accepted'],
    [
      ({ error, response }) =>
        importReason(error) === 'import_replaced' || response?.status === 507,
      'previous-closed',
      'clear-previous',
    ],
    [statusIs(400, 401, 413, 415, 429), 'previous-open', 'keep-previous'],
    [statusIs(403, 404, 423), 'unknown', 'keep-previous'],
    [otherwise, 'unknown', 'keep-previous'],
  ],
  part: [
    [accepted, 'open', 'accepted'],
    [missing, 'closed', 'show-error'],
    [statusIs(408, 423, 429, 507), 'open', 'retry'],
    [unconfirmed, 'unknown', 'retry'],
    [statusIs(400, 413, 415, 422), 'open', 'delete'],
    [otherwise, 'unknown', 'delete'],
  ],
  complete: [
    [accepted, 'closed', 'accepted'],
    [
      ({ error }) =>
        [
          'archive_job_running',
          'archive_jobs_busy',
          'storage_unavailable',
        ].includes(problemCode(error)),
      'open',
      'retry',
    ],
    [
      ({ error }) =>
        importReason(error) === 'import_retained' ||
        ['import_incomplete', 'storage_full'].includes(problemCode(error)),
      'open',
      'offer-retry',
    ],
    [missing, 'closed', 'show-error'],
    [statusIs(408, 423, 429, 507), 'open', 'offer-retry'],
    [unconfirmed, 'unknown', 'offer-retry'],
    [otherwise, 'unknown', 'delete'],
  ],
  delete: [
    [(answer) => accepted(answer) || missing(answer), 'closed', 'clear-retry'],
    [
      ({ error, response }) =>
        response?.status === 503 && importReason(error) === 'import_closed',
      'closed',
      'retry',
    ],
    [statusIs(429), 'open', 'retry'],
    [statusIs(408, 507), 'unknown', 'retry'],
    [unconfirmed, 'unknown', 'retry'],
    [otherwise, 'unknown', 'show-error'],
  ],
};

export function importResponse(
  step: ImportStep,
  answer: ImportAnswer,
): {
  readonly state: ImportResponseRule[1];
  readonly action: ImportAction;
} {
  const rule = importResponseRules[step].find(([matches]) => matches(answer));
  if (!rule) throw new Error('The import response table has no matching rule.');
  return { state: rule[1], action: rule[2] };
}

/**
 * Completes an import, and tries again after each wait of `delays` while the
 * server refuses it for a job that passes. It answers the last answer.
 *
 * @param wait the clock of the waits, which a test replaces.
 */
export async function completeWithRetries<T extends ImportAnswer>(
  complete: () => Promise<T>,
  wait: (milliseconds: number) => Promise<void>,
  delays: readonly number[] = completionRetryDelaysMs,
): Promise<T> {
  let answer = await complete();
  for (const delay of delays) {
    if (importResponse('complete', answer).action !== 'retry') return answer;
    await wait(delay);
    answer = await complete();
  }
  return answer;
}

/** A wait on the clock of the browser, which a stop ends early. */
function waitFor(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
    signal?.addEventListener('abort', () => resolve(), { once: true });
  });
}

/** The longest wait before a page tries a step of an import again by itself. */
const longestWaitSeconds = 30;

/** The seconds that a refusal asks the sender to wait, or `null`. */
function retryAfter({ response }: ImportAnswer): number | null {
  const stated = response?.headers.get('retry-after') ?? '';
  return /^\d+$/.test(stated) ? Number(stated) : null;
}

const isLimited = ({ error }: ImportAnswer) =>
  problemCode(error) === 'rate_limited';

/** How long an import must wait at a limit before it can go on, or `null`. */
function limitMessage(answer: ImportAnswer): string | null {
  const seconds = retryAfter(answer);
  if (!isLimited(answer) || seconds === null) return null;
  return `The server cannot take more of this import now. Wait ${counted(Math.ceil(seconds / 60), 'minute', 'minutes')}, then retry the import to continue.`;
}

async function sendImportWithRetries(
  accountId: string | null,
  step: 'part' | 'delete',
  send: () => Promise<ImportAnswer>,
  delays: readonly number[],
  signal?: AbortSignal,
): Promise<ImportAnswer> {
  const attempt = () => {
    mustShow(accountId);
    return send().catch((error: unknown): ImportAnswer => ({ error }));
  };
  let answer = await attempt();
  for (const delay of delays) {
    if (signal?.aborted || importResponse(step, answer).action !== 'retry')
      return answer;
    const seconds = retryAfter(answer);
    if (isLimited(answer) && seconds !== null && seconds > longestWaitSeconds)
      return answer;
    await waitFor(
      seconds === null ? delay : Math.min(seconds, longestWaitSeconds) * 1000,
      signal,
    );
    if (signal?.aborted) return answer;
    answer = await attempt();
  }
  return answer;
}

export class ResumableImportError extends Error {
  readonly importId: string;
  readonly retry: (() => Promise<ImportResult>) | undefined;

  constructor(
    importId: string,
    message: string,
    retry?: () => Promise<ImportResult>,
  ) {
    super(message);
    this.name = 'ResumableImportError';
    this.importId = importId;
    this.retry = retry;
  }
}

export class ReplacementImportError extends Error {
  constructor(answer: ImportAnswer) {
    super(importStepMessage(answer));
    this.name = 'ReplacementImportError';
  }
}

export class ImportCancellationPendingError extends Error {
  readonly retryCancellation: () => Promise<void>;

  constructor(
    refusal: Error,
    cancellationMessage: string,
    retryCancellation: () => Promise<void>,
  ) {
    super(`${refusal.message} ${cancellationMessage}`, { cause: refusal });
    this.name = 'ImportCancellationPendingError';
    this.retryCancellation = retryCancellation;
  }
}

/** The account of an import, and the workspace that it fills. */
export type ImportPlace = {
  readonly accountId: string | null;
  readonly workspaceId: string;
};

async function discardImport(
  place: ImportPlace,
  importId: string,
  refusal: Error,
): Promise<void> {
  const { accountId, workspaceId } = place;
  const answer = await sendImportWithRetries(
    accountId,
    'delete',
    () => abortWorkspaceImport({ path: { workspaceId, importId } }),
    [1_000],
  );
  if (importResponse('delete', answer).action === 'clear-retry') return;
  // The next start of an import removes this one, or the daily cleanup does.
  if (isLimited(answer)) return;
  const code = problemCode(answer.error);
  const message =
    answer.response?.status === 401 || code === 'unauthenticated'
      ? 'Sign in, then retry cancellation to remove the saved parts.'
      : (archiveJobMessage(code) ??
        (code === 'storage_unavailable'
          ? 'Storage is temporarily unavailable. Retry cancellation to remove the saved parts.'
          : 'Cancellation is pending. Retry cancellation to remove the saved parts.'));
  throw new ImportCancellationPendingError(refusal, message, () =>
    discardImport(place, importId, refusal),
  );
}

/** Removes the saved parts of an upload that a person gives up. */
export function cancelImport(
  place: ImportPlace,
  importId: string,
): Promise<void> {
  return discardImport(place, importId, new Error('The import was cancelled.'));
}

/** Retries completion with the upload that already holds the ZIP. */
export async function resumeImport(
  place: ImportPlace,
  importId: string,
): Promise<ImportResult> {
  const { accountId, workspaceId } = place;
  const complete = async () => {
    mustShow(accountId);
    return completeWorkspaceImport({ path: { workspaceId, importId } }).catch(
      (error: unknown) => ({ error, data: undefined }),
    );
  };
  const answer = await completeWithRetries(complete, (delay) => waitFor(delay));
  if (answer.error !== undefined || answer.data === undefined) {
    const { action } = importResponse('complete', answer);
    if (action === 'retry' || action === 'offer-retry')
      throw new ResumableImportError(
        importId,
        limitMessage(answer) ?? importStepMessage(answer),
      );
    const refusal = refuseImport(answer);
    if (action === 'delete') await discardImport(place, importId, refusal);
    throw refusal;
  }
  return answer.data;
}

/**
 * Imports one portable workspace archive. The server moves a picture into
 * the attachments folder and turns a wiki link into a standard link, and
 * names the files that it left out.
 *
 * The archive goes up in parts of the size that the server states, because
 * a proxy in front of the server refuses a large body. Each part is a slice of
 * the file, so the browser never holds the whole archive in memory, and the
 * completion reads it on the server. A completion that a busy server refused
 * tries again. A temporary part failure keeps the upload so a retry can
 * continue from that part.
 *
 * `signal` stops the upload and removes its parts. It has no effect after the
 * last part, because the server then stores the files.
 */
export async function importAll(
  place: ImportPlace,
  file: Blob,
  {
    signal,
    onProgress,
  }: {
    readonly signal?: AbortSignal;
    /** Runs with the bytes that the server has, and with all bytes last. */
    readonly onProgress?: (sent: number) => void;
  } = {},
): Promise<ImportResult> {
  const { accountId, workspaceId } = place;
  mustShow(accountId);
  const started = await startWorkspaceImport({
    path: { workspaceId },
    body: { size: file.size },
  }).catch((error: unknown) => ({ error, data: undefined }));
  if (started.error !== undefined || started.data === undefined) {
    if (importResponse('start', started).action === 'keep-previous')
      throw new ReplacementImportError(started);
    throw refuseImport(started);
  }
  const { importId, partBytes } = started.data;
  const parts = importPartRanges(file.size, partBytes);
  async function sendFrom(partNumber: number): Promise<ImportResult> {
    for (const part of parts.slice(partNumber - 1)) {
      const body = file.slice(part.start, part.end);
      onProgress?.(part.start);
      const sent = await sendImportWithRetries(
        accountId,
        'part',
        () =>
          sendWorkspaceImportPart({
            path: { workspaceId, importId, partNumber: part.partNumber },
            body,
            ...(signal === undefined ? {} : { signal }),
          }),
        [1_000, 2_000, 4_000],
        signal,
      );
      if (signal?.aborted) {
        await cancelImport(place, importId);
        signal.throwIfAborted();
      }
      const { action } = importResponse('part', sent);
      if (action === 'accepted') continue;
      if (action === 'retry')
        throw new ResumableImportError(
          importId,
          limitMessage(sent) ??
            'The upload stopped. Retry the import to continue.',
          () => sendFrom(part.partNumber),
        );
      const refusal = refuseImport(sent);
      if (action === 'delete') await discardImport(place, importId, refusal);
      throw refusal;
    }
    onProgress?.(file.size);
    return resumeImport(place, importId);
  }
  return sendFrom(1);
}
