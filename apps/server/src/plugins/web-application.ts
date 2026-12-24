/** The built browser application: its directory, its shell and its files. */
import { existsSync, readFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { googleAccountButtonClientId } from '../auth/google.ts';
import type { ServerConfig } from '../config.ts';
import {
  linkPreviewBlock,
  linkPreviewCardHref,
  linkPreviewPlaceholder,
} from '../link-preview.ts';
import { sendProblem, unknownAddress } from './problem-answer.ts';
import {
  googleIdentityWidget,
  turnstileWidget,
  type ShellWidget,
} from './security-headers.ts';
import {
  ApplicationShellError,
  prepareApplicationShell,
  sendApplicationShell,
  sendStaticFile,
  servesApplicationShell,
  servesBrowserAssets,
  statFile,
  type ApplicationShell,
} from './static-assets.ts';

/** The built browser assets of this deployment, or `null` when there are none. */
const defaultWebDist = resolve(import.meta.dirname, '../../../web/dist/web');

/**
 * The directory of the built browser assets.
 *
 * One decider, because two parts of the composition read it: the static
 * handler serves from it, and the published page reads the stylesheet of the
 * shell document in it.
 */
export function webAssetsDirectory(
  configured: string | null | undefined,
): string | null {
  if (configured !== undefined) return configured;
  return existsSync(defaultWebDist) ? defaultWebDist : null;
}

/**
 * The link preview of this configuration and this build, or `null` when the
 * build holds no card.
 *
 * It reads the canonical origin of the configuration and never a request, so
 * a forged Host header cannot change it.
 */
export function linkPreviewOf(
  config: ServerConfig,
  webDist: string | null,
): string | null {
  const card = webDist === null ? null : linkPreviewCardHref(webDist);
  return card === null ? null : linkPreviewBlock(config.origin, card);
}

/**
 * The widgets of the shell policy of this configuration. The Google account
 * button needs its sources only when the pages show it.
 */
function widgetsOf(config: ServerConfig): readonly ShellWidget[] {
  return [
    ...(config.turnstile === null ? [] : [turnstileWidget]),
    ...(googleAccountButtonClientId(config.google) === null
      ? []
      : [googleIdentityWidget]),
  ];
}

/**
 * The application shell of one start, or `null` when the server answers the
 * built `index.html` from disk.
 *
 * A directory with no shell, or a shell with no placeholder, such as a site
 * that is not this application, keeps the file answer and writes no preview.
 * A shell with the placeholder and no single card, or with two placeholders,
 * came from a broken build, so it refuses the start.
 */
function applicationShellOf(
  config: ServerConfig,
  webDist: string,
): ApplicationShell | null {
  const path = resolve(webDist, 'index.html');
  if (statFile(path) === null) return null;
  const html = readFileSync(path, 'utf8');
  if (!html.includes(linkPreviewPlaceholder)) return null;
  const block = linkPreviewOf(config, webDist);
  if (block === null)
    throw new ApplicationShellError(
      'names a link preview, but assets/ holds no single card. Build the web application again.',
    );
  return prepareApplicationShell(
    html,
    linkPreviewPlaceholder,
    block,
    widgetsOf(config),
  );
}

/** The built files of one start. */
export type WebApplication = {
  readonly directory: string;
  readonly shell: ApplicationShell | null;
  readonly widgets: readonly ShellWidget[];
};

export function readWebApplication(
  config: ServerConfig,
  configured: string | null | undefined,
): WebApplication | null {
  const directory = webAssetsDirectory(configured);
  return directory === null
    ? null
    : {
        directory,
        shell: applicationShellOf(config, directory),
        widgets: widgetsOf(config),
      };
}

function decodedPathOf(rawPath: string): string | null {
  try {
    return decodeURIComponent(rawPath);
  } catch {
    // A malformed path is not a web asset. The not-found problem answers it
    // without exposing a filesystem detail.
    return null;
  }
}

/** Answers a built file or the shell, or `null` when the address names none. */
function answerFromBuild(
  web: WebApplication,
  request: FastifyRequest,
  reply: FastifyReply,
): FastifyReply | null {
  const { directory, shell, widgets } = web;
  const rawPath = request.url.split('?')[0] ?? '/';
  const decodedPath = decodedPathOf(rawPath);
  // Both readings of the address must leave the built assets, because an
  // escape that hides the name of a boundary is still that boundary.
  if (
    !servesBrowserAssets(rawPath) ||
    (decodedPath !== null && !servesBrowserAssets(decodedPath))
  )
    return null;
  // Source maps are not served. A `.map` request is never a web asset and never
  // falls back to the application shell, so the built image serves no source
  // map even though the build writes one.
  if (
    [rawPath, decodedPath ?? ''].some((p) => p.toLowerCase().endsWith('.map'))
  )
    return null;

  const indexPath = resolve(directory, 'index.html');
  if (decodedPath !== null) {
    const targetPath = resolve(directory, '.' + decodedPath);
    // The shell on disk holds the placeholder of the link preview, so
    // its own address answers the shell of this start too.
    if (shell !== null && targetPath === indexPath)
      return sendApplicationShell(request, reply, shell);
    if (targetPath.startsWith(`${directory}/`) && statFile(targetPath) !== null)
      return sendStaticFile(request, reply, {
        filePath: targetPath,
        relativePath: relative(directory, targetPath).split(sep).join('/'),
        widgets,
      });
  }
  // The file is missing. Only an address that names a page of the
  // router on the device receives the shell; an address that names a
  // file receives the not-found problem, because a script that
  // arrives as HTML is refused by `nosniff` and hides the real cause.
  if (!servesApplicationShell(decodedPath ?? rawPath)) return null;
  if (shell !== null) return sendApplicationShell(request, reply, shell);
  if (statFile(indexPath) === null) return null;
  return sendStaticFile(request, reply, {
    filePath: indexPath,
    relativePath: 'index.html',
    widgets,
  });
}

/**
 * The share target of the installed application, `sharePath` of
 * `apps/web/src/pwa/app-entries.ts`.
 *
 * The installed worker answers a share on the device. A share comes here only
 * when that worker is missing or older than the manifest. The server reads
 * none of it, and the page says what to do.
 */
const sharePath = '/share';

/** Answers every address that no operation serves. */
export function answerOtherAddresses(
  app: FastifyInstance,
  web: WebApplication | null,
): void {
  app.setNotFoundHandler(async (request, reply) => {
    if (
      web !== null &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      const answer = answerFromBuild(web, request, reply);
      if (answer !== null) return answer;
    }
    if (
      web !== null &&
      request.method === 'POST' &&
      request.url.split('?')[0] === sharePath
    )
      return reply.redirect(`${sharePath}?failed=worker`, 303);
    await sendProblem(request, reply, unknownAddress);
  });
}
