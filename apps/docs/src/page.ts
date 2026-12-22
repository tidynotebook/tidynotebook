/**
 * The HTML document of one page of the documentation site.
 *
 * This module writes every element that the site draws around the text of a
 * page: the header, the contents, the list of the headings, the previous and
 * the next page, the search dialog, the home page, and the page that answers
 * an address with no page. It reads no file and writes no file, so a unit test
 * drives every part of it.
 *
 * **The look of the site is `docs.css`.** The `docs-` classes name its parts.
 * The search dialog, the public footer, the keyboard hint and the icons come
 * from `packages/ui`, and `docs.css` gives them the palette of the site. The
 * page loads the built stylesheet of the application for them, which
 * `apps/web/src/tailwind.css` writes with the classes of this file registered
 * as a source.
 *
 * **The text of a page is already safe.** It arrives as the output of
 * `renderMarkdown`, the one sanitized renderer, with the design of
 * `article.ts`. Every other value passes `escapeText` or `escapeAttribute`.
 */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  renderPublicFooter,
  hostedFooterColumns,
  AppMarkIcon,
  ChevronRightIcon,
  CloseIcon,
  CopyIcon,
  MenuIcon,
  SearchIcon,
  buttonClassName,
  kbdClassName,
  pageGutter,
  rowClassName,
  type IconProps,
} from '@tidynotebook/ui';
import {
  searchDescription,
  slugOf,
  type GuideEntry,
  type GuideGroup,
  type GuidePage,
} from './guide.ts';
import { editHref, markdownHref, pageHref } from './links.ts';
import type { MovedHeading } from './moved.ts';
import {
  absoluteAddress,
  productName,
  repositoryUrl,
  siteName,
  socialPreview,
  type SiteSettings,
} from './site.ts';

/** Text that a person reads, with every markup character removed. */
export function escapeText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

/** One attribute value, with the quote and the markup characters removed. */
export function escapeAttribute(value: string): string {
  return escapeText(value).replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

/** One icon of the set, as static markup. */
function icon(
  component: (props: IconProps) => ReactNode,
  size: 16 | 20 = 16,
  className = 'shrink-0',
): string {
  return renderToStaticMarkup(createElement(component, { size, className }));
}

/** The assets of the built site that a page names. */
export type SiteAssets = {
  /** The stylesheets, in order. */
  readonly stylesheets: readonly string[];
  /** The one client module. */
  readonly script: string;
  /** The icon of the product. */
  readonly icon: string | null;
};

/** A page next to this one in the reading order. */
export type PageLink = {
  readonly title: string;
  readonly href: string;
};

/** What one page of the site shows. */
export type PageView = {
  readonly settings: SiteSettings;
  readonly assets: SiteAssets;
  readonly groups: readonly GuideGroup[];
  readonly page: GuidePage;
  /** The group of the page, or `null` for the home page. */
  readonly group: string | null;
  /** The sanitized HTML of the page text. */
  readonly html: string;
  /** The Markdown copy of the page, which the copy control writes. */
  readonly markdown: string;
  readonly previous: PageLink | null;
  readonly next: PageLink | null;
  /** Generated pages name their contract, instead of a guide edit address. */
  readonly sourceHref?: string;
  /** The first page of each kind of reader, on the home page alone. */
  readonly doors?: readonly GuideEntry[];
  /** The headings that left this page, with their new addresses. */
  readonly moved?: readonly MovedHeading[];
};

/** The full screen layer of the search dialog, with the scrim behind it. */
export const searchDialogClasses =
  'm-0 h-full max-h-none w-full max-w-none bg-transparent px-0 pb-0 pt-20 backdrop:bg-scrim/40';

/** The raised panel of the search dialog, like a dialog of `packages/ui`. */
export const searchPanelClasses =
  'mx-auto flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-xl border border-edge-subtle bg-card text-ink shadow-modal';

/** The field row at the top of the search panel. */
export const searchFieldRowClasses =
  'flex items-center gap-2 border-b border-edge-line pl-4 pr-2';

/** The field of the search, as the command palette of the application draws it. */
export const searchFieldClasses =
  'min-w-0 flex-1 border-0 bg-transparent py-3 text-body text-strong outline-none placeholder:text-muted';

/** The list of the results. */
export const searchResultsClasses =
  'm-0 flex max-h-96 list-none flex-col gap-1 overflow-y-auto p-2';

/** One result: a row of the recipe that holds a title and an excerpt. */
export const searchResultClasses = rowClassName({
  className: 'flex-col items-start gap-0 py-2',
});

/** The excerpt of a result, with the matched words marked. */
export const searchExcerptClasses =
  'line-clamp-2 text-body text-muted [&_mark]:bg-transparent [&_mark]:font-medium [&_mark]:text-strong';

/** The sentence that states the number of results, or that none match. */
export const searchStatusClasses = 'm-0 px-4 pb-3 pt-1 text-body text-muted';

/** The keyboard hint of the search buttons. */
const searchHint = `<kbd class="${kbdClassName()}">/</kbd>`;

/** The words of the controls of the site, in one place. */
export const words = {
  skip: 'Skip to the text',
  openContents: 'Open the contents',
  closeContents: 'Close the contents',
  contents: 'Contents',
  openApp: 'Open the app',
  search: 'Search',
  searchLabel: 'Search the docs',
  searchPlaceholder: 'Search the docs',
  closeSearch: 'Close the search',
  onThisPage: 'On this page',
  copyPage: 'Copy as Markdown',
  copied: 'Copied',
  viewMarkdown: 'View as Markdown',
  previous: 'Previous',
  next: 'Next',
  morePages: 'More pages',
  start: 'Where to start',
  editPage: 'Edit this page on GitHub',
  source: 'Source on GitHub',
  forAgents: 'For agents: llms.txt',
  copyCode: 'Copy',
  missingTitle: 'This page does not exist',
  missingText: 'Check the address, or look for the page in the docs.',
  missingAction: 'Open the docs',
} as const;

/** The `<head>` of every page. */
function head(
  settings: SiteSettings,
  assets: SiteAssets,
  title: string,
  description: string,
  path: string | null,
  extra: readonly string[],
): string {
  const styles = assets.stylesheets.map(
    (href) => `<link rel="stylesheet" href="${escapeAttribute(href)}">`,
  );
  const image = escapeAttribute(
    absoluteAddress(settings, `${settings.base}${socialPreview.file}`),
  );
  const lines = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeText(title)}</title>`,
    `<meta name="description" content="${escapeAttribute(description)}">`,
    `<meta property="og:title" content="${escapeAttribute(title)}">`,
    `<meta property="og:description" content="${escapeAttribute(description)}">`,
    `<meta property="og:site_name" content="${escapeAttribute(siteName)}">`,
    ...(settings.origin === null || path === null
      ? []
      : [
          `<meta property="og:url" content="${escapeAttribute(absoluteAddress(settings, path))}">`,
        ]),
    '<meta property="og:type" content="website">',
    '<meta name="twitter:card" content="summary_large_image">',
    ...(settings.origin === null
      ? []
      : [
          `<meta property="og:image" content="${image}">`,
          `<meta property="og:image:type" content="${socialPreview.type}">`,
          `<meta property="og:image:width" content="${socialPreview.width}">`,
          `<meta property="og:image:height" content="${socialPreview.height}">`,
          `<meta property="og:image:alt" content="${escapeAttribute(socialPreview.alt)}">`,
          `<meta name="twitter:image" content="${image}">`,
        ]),
    `<link rel="icon" type="image/x-icon" sizes="16x16 32x32 48x48" href="${escapeAttribute(settings.base)}favicon.ico">`,
    `<link rel="apple-touch-icon" sizes="180x180" href="${escapeAttribute(settings.base)}apple-touch-icon.png">`,
    ...(assets.icon === null
      ? []
      : [
          `<link rel="icon" type="image/svg+xml" href="${escapeAttribute(assets.icon)}">`,
        ]),
    `<link rel="alternate" type="text/plain" title="llms.txt" href="${escapeAttribute(absoluteAddress(settings, `${settings.base}llms.txt`))}">`,
    ...extra,
    ...styles,
    `<script type="module" src="${escapeAttribute(assets.script)}"></script>`,
  ];
  return lines.map((line) => `    ${line}`).join('\n');
}

/** The address of the hosted application. */
const appUrl = 'https://app.tidynotebook.com';

/** The start of the body of every page: the skip link and the header. */
function header(settings: SiteSettings): string {
  return `<a class="docs-skip" href="#docs-text">${words.skip}</a>
    <header class="docs-bar">
      <button type="button" class="docs-burger" data-docs-menu data-docs-close-label="${words.closeContents}" aria-controls="docs-contents" aria-expanded="false" aria-label="${words.openContents}" title="${words.openContents}">${icon(MenuIcon, 20)}</button>
      <a class="docs-brand" href="${escapeAttribute(settings.base)}" aria-label="${productName} Docs">${icon(AppMarkIcon, 20)}${productName} <span>Docs</span></a>
      <button type="button" class="docs-find" data-docs-search aria-keyshortcuts="/ Control+K Meta+K" aria-label="${words.searchLabel}">${icon(SearchIcon, 20)}<span>${words.search}</span>${searchHint}</button>
      <a class="docs-bar-link" href="${repositoryUrl}" rel="noopener noreferrer">GitHub</a>
      <a class="docs-open" href="${appUrl}">${words.openApp}</a>
    </header>`;
}

/** The contents of the site, with the group of the current page open. */
function contents(
  settings: SiteSettings,
  groups: readonly GuideGroup[],
  current: string | null,
  className = 'docs-side',
): string {
  const under = (entry: GuideEntry): boolean =>
    entry.file === current ||
    (entry.children ?? []).some((child) => child.file === current);
  const row = (entry: GuideEntry): string => {
    const { children } = entry;
    const nested =
      children === undefined || !under(entry)
        ? ''
        : `<ul>${children.map(row).join('')}</ul>`;
    return `<li><a href="${escapeAttribute(pageHref(settings, slugOf(entry.file)))}"${entry.file === current ? ' aria-current="page"' : ''}>${escapeText(entry.title)}</a>${nested}</li>`;
  };
  const open = Math.max(
    0,
    groups.findIndex((group) => group.pages.some(under)),
  );
  const sections = groups.map(
    (group, at) =>
      `<details${at === open ? ' open' : ''}><summary>${escapeText(group.title)}${icon(ChevronRightIcon, 16, 'docs-chevron')}</summary><ul>${group.pages.map(row).join('\n          ')}</ul></details>`,
  );
  return `<nav id="docs-contents" class="${className}" aria-label="${words.contents}" data-docs-contents>
        ${sections.join('\n        ')}
        <div class="docs-side-links"><a href="${appUrl}">${words.openApp}</a><a href="${repositoryUrl}" rel="noopener noreferrer">GitHub</a></div>
      </nav>`;
}

/** The control that copies the page as Markdown. */
const copyPageControl = `<button type="button" class="docs-copy" data-docs-copy-page data-docs-copied="${words.copied}">${icon(CopyIcon)}<span data-docs-copy-label>${words.copyPage}</span></button>`;

/** The list of the main headings of a page, beside its text. */
function outline(page: GuidePage): string {
  const headings = page.headings.filter((heading) => heading.depth === 2);
  if (headings.length < 2) return '<div class="docs-toc"></div>';
  const rows = headings.map(
    (heading) =>
      `<li><a href="#${escapeAttribute(heading.id)}">${escapeText(heading.text)}</a></li>`,
  );
  return `<aside class="docs-toc" aria-label="${words.onThisPage}">
        <h2>${words.onThisPage}</h2>
        <ol>${rows.join('\n          ')}</ol>
        ${copyPageControl}
      </aside>`;
}

/** The previous and the next page. */
function pager(view: PageView): string {
  const link = (target: PageLink | null, hint: string, rel: string): string =>
    target === null
      ? ''
      : `<a rel="${rel}" href="${escapeAttribute(target.href)}"><span>${hint}</span><strong>${escapeText(target.title)}</strong></a>`;
  const links =
    link(view.previous, words.previous, 'prev') +
    link(view.next, words.next, 'next');
  return links === ''
    ? ''
    : `<nav class="docs-pager" aria-label="${words.morePages}">${links}</nav>`;
}

/** The public footer of the project, under every page. */
function footer(settings: SiteSettings, assets: SiteAssets): string {
  return `<div class="docs-foot">${renderPublicFooter({ home: 'https://tidynotebook.com', columns: hostedFooterColumns, icon: assets.icon ?? `${settings.base}favicon.svg` })}</div>`;
}

/** The search dialog and the two templates that the client script fills. */
function searchDialog(): string {
  const close = buttonClassName({
    variant: 'ghost',
    iconOnly: true,
    size: 'compact',
  });
  return `<dialog id="docs-search" class="${searchDialogClasses}" aria-label="${words.searchLabel}" data-docs-search-dialog>
      <div class="${pageGutter} h-full">
        <div class="${searchPanelClasses}" data-docs-search-panel>
          <form class="${searchFieldRowClasses}" role="search" data-docs-search-form>
            <label class="sr-only" for="docs-search-field">${words.searchLabel}</label>
            <span class="flex text-muted" aria-hidden="true">${icon(SearchIcon)}</span>
            <input id="docs-search-field" class="${searchFieldClasses}" type="text" enterkeyhint="search" name="q" autocomplete="off" spellcheck="false" placeholder="${words.searchPlaceholder}" aria-controls="docs-search-results" data-docs-search-field>
            <button type="button" class="${close}" aria-label="${words.closeSearch}" title="${words.closeSearch}" data-docs-search-close>${icon(CloseIcon)}</button>
          </form>
          <p class="${searchStatusClasses}" role="status" aria-live="polite" data-docs-search-status></p>
          <ul id="docs-search-results" class="${searchResultsClasses}" data-docs-search-results></ul>
        </div>
      </div>
    </dialog>
    <template data-docs-search-result>
      <li><a class="${searchResultClasses}" href=""><span class="text-label text-strong" data-docs-result-title></span><span class="${searchExcerptClasses}" data-docs-result-excerpt></span></a></li>
    </template>
    <template data-docs-code-copy>
      <button type="button" class="docs-copy" data-docs-copy-code data-docs-copied="${words.copied}">${icon(CopyIcon)}<span data-docs-copy-label>${words.copyCode}</span></button>
    </template>`;
}

/** The text of a page between its contents and its headings. */
function articlePage(view: PageView): string {
  const { settings, page } = view;
  return `<div class="docs-page">
      ${contents(settings, view.groups, page.file)}
      <main id="docs-text" class="docs-text" tabindex="-1">
        <p class="docs-where">${escapeText(view.group ?? productName)}</p>
        <article class="docs-article" data-pagefind-body>
${view.html}
        </article>
        ${pager(view)}
        <nav aria-label="Page resources" class="docs-resources">
          ${copyPageControl}
          <a href="${escapeAttribute(markdownHref(settings, page.slug))}">${words.viewMarkdown}</a>
          <a href="${escapeAttribute(view.sourceHref ?? editHref(page.file))}" rel="noopener noreferrer">${view.sourceHref === undefined ? words.editPage : words.source}</a>
          <a href="${escapeAttribute(`${settings.base}llms.txt`)}">${words.forAgents}</a>
        </nav>
      </main>
      ${outline(page)}
    </div>`;
}

/** The home page: the search, the first page of each reader, and every page. */
function homePage(view: PageView, doors: readonly GuideEntry[]): string {
  const { settings, page } = view;
  const href = (entry: GuideEntry): string =>
    escapeAttribute(pageHref(settings, slugOf(entry.file)));
  return `${contents(settings, view.groups, null, 'docs-side docs-side-phone')}
    <main id="docs-text" class="docs-home" tabindex="-1">
      <div class="docs-hero">
        <div data-pagefind-body><h1>${escapeText(page.title)}</h1><p class="docs-lead">${escapeText(page.description)}</p></div>
        <button type="button" class="docs-big-find" data-docs-search>${icon(SearchIcon, 20)}${words.searchLabel}${searchHint}</button>
      </div>
      <nav class="docs-doors" aria-label="${words.start}">${doors.map((door) => `<a href="${href(door)}"><strong>${escapeText(door.title)}</strong><span>${escapeText(door.summary)}</span></a>`).join('')}</nav>
      <div class="docs-all">${view.groups
        .map(
          (group) =>
            `<section><h2>${escapeText(group.title)}</h2><ul>${group.pages.map((entry) => `<li><a href="${href(entry)}">${escapeText(entry.title)}</a></li>`).join('')}</ul></section>`,
        )
        .join('')}</div>
    </main>`;
}

/** The whole document of one page. */
// Docs is the project's own hosted site. It explicitly uses hosted navigation,
// including builds for another origin or base path through site.ts. Installation
// pages use the installation-safe footer defaults instead.
export function pageDocument(view: PageView): string {
  const { settings, page, doors, moved = [] } = view;
  const title = page.slug === '' ? siteName : `${page.title} | ${siteName}`;
  const canonical =
    settings.origin === null
      ? []
      : [
          `<link rel="canonical" href="${escapeAttribute(absoluteAddress(settings, pageHref(settings, page.slug)))}">`,
        ];
  return `<!doctype html>
<html lang="en">
  <head>
${head(
  settings,
  view.assets,
  title,
  searchDescription(page, view.groups),
  pageHref(settings, page.slug),
  [
    ...canonical,
    `<link rel="alternate" type="text/markdown" title="${words.viewMarkdown}" href="${escapeAttribute(markdownHref(settings, page.slug))}">`,
  ],
)}
  </head>
  <body class="docs" data-docs-base="${escapeAttribute(settings.base)}">
    ${header(settings)}
    ${doors === undefined ? articlePage(view) : homePage(view, doors)}
    ${footer(settings, view.assets)}
    <template data-docs-markdown>${escapeText(view.markdown)}</template>${
      moved.length === 0
        ? ''
        : `
    <template data-docs-moved>${moved.map((heading) => `<a data-docs-from="${escapeAttribute(heading.from)}" href="${escapeAttribute(pageHref(settings, slugOf(heading.file), heading.to === '' ? '' : `#user-content-${heading.to}`))}"></a>`).join('')}</template>`
    }
    ${searchDialog()}
  </body>
</html>
`;
}

/** The document that answers an address with no page. */
export function missingDocument(
  settings: SiteSettings,
  assets: SiteAssets,
  groups: readonly GuideGroup[],
): string {
  return `<!doctype html>
<html lang="en">
  <head>
${head(settings, assets, `${words.missingTitle} | ${siteName}`, words.missingText, null, ['<meta name="robots" content="noindex">'])}
  </head>
  <body class="docs" data-docs-base="${escapeAttribute(settings.base)}">
    ${header(settings)}
    ${contents(settings, groups, null, 'docs-side docs-side-phone')}
    <main id="docs-text" class="docs-missing" tabindex="-1">
      <h1>${words.missingTitle}</h1>
      <p>${words.missingText}</p>
      <a class="docs-open" href="${escapeAttribute(settings.base)}">${words.missingAction}</a>
    </main>
    ${footer(settings, assets)}
    ${searchDialog()}
  </body>
</html>
`;
}
