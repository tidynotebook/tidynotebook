import {
  staticButtonClasses,
  staticFieldClasses,
  staticTextAreaClasses,
  staticTaskBoxClasses,
  codeFigureClassName,
  noteProseClassName,
} from '@tidynotebook/ui/static';
import {
  renderPublicFooter,
  type PublicFooterOptions,
} from '@tidynotebook/ui/public-footer';
/**
 * The document that a reader of a published link receives.
 *
 * The published page is one HTML document that the server builds, and it is the
 * answer for every state of a link: the note, the list of a folder, the
 * password form, or the sentence that says the link is not available. One more
 * sentence under it says what to do next. This module writes that document and
 * nothing else. It reads no store, it resolves no address, and it holds no rule
 * about what a link opens, so a unit test drives every state of it.
 *
 * **The body is already safe.** The note arrives as the output of
 * `renderMarkdown`, which is the one sanitized renderer of the product. Every
 * other value that this module writes passes `escapeText` or `escapeAttribute`
 * first, so no name and no address can end an element or start an attribute.
 *
 * **The page holds no script of its own.** There is no inline script, no
 * module, and no event attribute, so the content policy of
 * `plugins/security-headers.ts` refuses every script source. The password form
 * is therefore a plain form that sends the form encoding of HTML, and the
 * server answers this document again. A note that holds a diagram or a code
 * block is the one exception: the page names the one script of a published
 * page, which draws each diagram in the frame of the editor and puts a copy
 * action on each code block, and its policy names that one file. With no script
 * the page shows the source of each diagram and each block with its label.
 *
 * **Presentation comes from the built application stylesheet.** The document
 * loads the stylesheet of the shell, so the page cannot drift from the theme.
 * The note body is generated markup that a class attribute cannot reach, so
 * the one class string below styles it through descendant variants, with every
 * value from the named scale and the central theme. That is the case where a
 * typed adapter may set presentation in TypeScript, and
 * `tools/checks/check-design-rules.mjs` lists this file as design code.
 * `apps/web/src/tailwind.css` registers this file as a source, so
 * the build emits exactly these utilities. The root
 * states no appearance, so the stylesheet paints the Default palette of the
 * preference of the device of the reader.
 */

import { publicLayout } from './public-layout.ts';
import type { ReportReason } from '@tidynotebook/core';
import { productName } from '@tidynotebook/core';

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

/**
 * The name of a note, as a person reads it.
 *
 * The stored path carries the folder and the one `.md` suffix, and both are
 * storage. A person reads the last segment without the suffix.
 */
export function readableNoteName(path: string): string {
  const last = path.slice(path.lastIndexOf('/') + 1);
  return last.endsWith('.md') ? last.slice(0, -3) : last;
}

/** One note that a folder link lists. */
export type PublishedListEntry = {
  readonly name: string;
  /** The folder of the note below the folder of the link, or `null`. */
  readonly folder: string | null;
  readonly href: string;
};

/** What the page shows. */
export type PublishedPageView =
  /** The link opens nothing now, whatever the cause. */
  | { readonly kind: 'unavailable' }
  /** The link asks for a password. */
  | { readonly kind: 'locked' }
  /** One note, with the way back to the list of a folder link. */
  | {
      readonly kind: 'note';
      /** The name of a note whose text does not start with a heading. */
      readonly name: string | null;
      /** The sanitized HTML of the note. */
      readonly body: string;
      /** The address of the list of this link, or `null` for a note link. */
      readonly listHref: string | null;
    }
  /** Every note that a folder link opens. */
  | {
      readonly kind: 'list';
      readonly notes: readonly PublishedListEntry[];
    }
  /** The report form of a link. */
  | {
      readonly kind: 'report';
      readonly reasons: readonly ReportReason[];
    }
  /** The answer after a report, whatever the report stored. */
  | { readonly kind: 'reported' };

/** What the document needs besides the view. */
export type PublishedDocumentInput = {
  readonly footer?: PublicFooterOptions;
  readonly view: PublishedPageView;
  /** The stylesheets of the built application document, in order. */
  readonly stylesheets: readonly string[];
  /** Where the form of this state sends its fields. */
  readonly formAction: string;
  readonly accessFailed?: boolean;
  /**
   * The address of the report page of this link, or `null`. Every state of a
   * live link carries it, so a reader can report what the link shows or asks.
   */
  readonly reportHref?: string | null;
  readonly reportBackHref?: string;
  /**
   * The address of the script of a published page, or `null`.
   *
   * A note with a diagram, a code block, or inline math carries it. The
   * content policy of the page names the same address.
   */
  readonly pageScript?: string | null;
  /**
   * The link preview of the installation, or `null`. It is the
   * same block for every view, so the document reads nothing of the view
   * for it.
   */
  readonly linkPreview?: string | null;
};

/**
 * The sentence of a link that opens nothing.
 *
 * It is the sentence of the refusal shape of the contract, so the page and the
 * two subresources of the reader path say one thing. The four causes must read
 * alike, so the screen has one sentence for them.
 */
export const unavailableSentence = 'This link is not available.';

/** The sentence of a link that asks for a password. */
export const lockedSentence = 'This shared page has a password.';

/**
 * The words under the heading of a link that opens nothing.
 *
 * The sentence is the same for each of the four causes of a refusal, so it
 * tells a reader what to do next and nothing about why the link failed.
 */
export const unavailableHint =
  'Ask the person who sent you the link for a new one.';

/** The words under the heading of a link that asks for a password. */
export const lockedHint =
  'The person who sent you the link chose this password. Enter it to read the page.';

/** The warning that keeps a reader from giving the password of an account. */
export const lockedWarning = `This is not a sign-in page. Do not enter your ${productName} password or the password of any other account.`;
/** The words are the same for each cause, so they tell nothing about the link. */
export const accessFailedMessage =
  'This password did not open the page. Check it, or ask the person who sent you the link.';

/** The words of the empty list of a folder link. */
export const emptyListSentence = 'This folder holds no notes.';

/** The heading of the report page. */
export const reportHeading = 'Report this page';

/** The sentence under the heading of the report page. */
const reportSentence =
  'Tell the administrators of this server why this page is harmful. They can take the link down.';

/** The words of the report link at the foot of a page. */
const reportLinkWords = 'Report this page';

/** The sentence after a report. It is the same whatever the report stored. */
export const reportedSentence =
  'Thank you. The administrators of this server read each report.';

/** The words of each reason, in the order of the form. */
export const reportReasonWords: Readonly<Record<ReportReason, string>> = {
  phishing: 'It asks for a password, a payment or personal data',
  malware: 'It holds a harmful file',
  illegal: 'It holds illegal content',
  harassment: 'It attacks or threatens a person',
  spam: 'It is spam',
  other: 'Another reason',
};

/** The heading of the list of a folder link. */
const listHeading = 'Notes';

/** The words of the link back to the list of a folder link. */
const listLinkWords = 'All notes';

/** The layout of the one column of a page that shows content. */
export const pageClasses = `${publicLayout.reading} flex flex-col gap-12 py-8`;

/**
 * The layout of the page of a link that opens nothing. The password form does
 * not use it, because a page that asks a stranger for a password must not look
 * like the sign-in page.
 *
 * It is the narrow column in the middle of the screen of the screens before a
 * session, `AuthFrame` in `apps/web/src/features/accounts/accounts.tsx`, so a
 * reader meets one short block.
 */
const gateClasses =
  'mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 px-6 py-12 coarse:px-4';

/** The heading of a page that shows no content, the title of a page. */
const gateHeadingClasses = 'm-0 text-title-page tracking-heading text-strong';

/** The one sentence under the heading of a page that shows no content. */
const gateHintClasses = 'm-0 text-secondary text-muted';

/**
 * The classes of the box of a published task: `taskBoxClassName` of
 * `packages/ui/src/control-classes.ts` under the variant of the box of a task
 * item. See {@link publishedButtonClasses}.
 */
export const publishedTaskBoxClasses = staticTaskBoxClasses;

/**
 * The classes of a code figure of the note: `codeFigureClassName` of
 * `packages/ui/src/code-figure.ts`, shared with the application.
 */
export const publishedCodeFigureClasses = codeFigureClassName;

/**
 * The typography of the note body.
 *
 * The markup comes from the sanitized renderer, so no class attribute of this
 * server reaches it. A descendant variant is the utility that does, and every
 * value below is a named step of the central theme: the note type scale, the
 * standard spacing scale, the tracking scale, and the semantic colours of the
 * theme registry.
 *
 * This page is the second renderer of one note, so it draws what the live
 * preview of `packages/editor` draws. Each group below names the rule of
 * `packages/editor/src/editor-theme.ts` that it follows: the heading ramp, the
 * quote bar, the code card, the task box, the grid of a table, the inline HTML
 * elements, and the code colours.
 */
export const noteBodyClasses = [
  // The note is the product, so its body reads in the strong text colour, as
  // the editor draws it.
  noteProseClassName,
  // The page gap sets the space under the note, so the last block keeps none.
  // A code figure sets its margin with a more specific selector, so this
  // one is important.
  '[&>:last-child]:mb-0!',
  'text-note text-strong',
  // The heading ramp of the note: one weight, the size of the step states the
  // level, and the two large steps tighten their letters (`headingRules`).
  '[&_h1]:mt-8 [&_h1]:mb-4 [&_h1]:text-note-h1 [&_h1]:font-note-heading [&_h1]:tracking-display [&_h1]:text-strong',
  '[&_h2]:mt-8 [&_h2]:mb-3 [&_h2]:text-note-h2 [&_h2]:font-note-heading [&_h2]:tracking-heading [&_h2]:text-strong',
  '[&_h3]:mt-6 [&_h3]:mb-2 [&_h3]:text-note-h3 [&_h3]:font-note-heading [&_h3]:tracking-heading [&_h3]:text-strong',
  '[&_h4]:mt-6 [&_h4]:mb-2 [&_h4]:text-note-h4 [&_h4]:font-note-heading [&_h4]:text-strong',
  '[&_h5]:mt-4 [&_h5]:mb-2 [&_h5]:text-note-h5 [&_h5]:font-note-heading [&_h5]:text-strong',
  '[&_h6]:mt-4 [&_h6]:mb-2 [&_h6]:text-note-h6 [&_h6]:font-note-heading [&_h6]:text-strong',
  '[&_p]:my-4',
  '[&_:is(ul,ol)]:my-4 [&_:is(ul,ol)]:leading-note-list',
  '[&_li]:my-note-list-item [&_li>:is(ul,ol)]:mt-note-list-item [&_li>:is(ul,ol)]:mb-0',
  '[&_ul]:list-disc',
  '[&_ol]:list-decimal',
  // A nested ordered list takes the next style of the one cycle of
  // `packages/markdown/src/ordered-markers.ts`, as the live preview draws it. A
  // deeper selector wins, so each level states its own style, through two turns
  // of the cycle. `published-styles.test.ts` holds the copy.
  '[&_ol_ol]:list-lower-alpha [&_ol_ol_ol]:list-lower-roman',
  '[&_ol_ol_ol_ol]:list-decimal [&_ol_ol_ol_ol_ol]:list-lower-alpha [&_ol_ol_ol_ol_ol_ol]:list-lower-roman',
  // A task item draws the task box where the bullet of an item stands, and no
  // bullet. The box is the native disabled checkbox with its appearance
  // removed: the component edge and the page fill at rest, the ink fill when
  // the task is done. The check mark is the element after the box, and it lies
  // over the box while the box is checked.
  '[&_li.task-list-item]:list-none [&_li.task-list-item]:relative [&_li.task-list-item]:min-h-lh',
  '[&_li.task-list-item>p:first-child]:mt-0 [&_li.task-list-item>p:last-child]:mb-0 [&_li.task-list-item>p:has(+:is(ul,ol))]:mb-0',
  'content-published-task-marker:absolute content-published-task-marker:-start-note-list-indent content-published-task-marker:top-note-list-marker-offset',
  publishedTaskBoxClasses,
  '[&_.task-list-item_input:checked]:border-accent-fill [&_.task-list-item_input:checked]:bg-accent-fill',
  '[&_.notes-task-mark]:hidden [&_.notes-task-mark]:size-4 [&_.notes-task-mark]:text-on-accent',
  '[&_input:checked+.notes-task-mark]:inline-block',
  '[&_a]:text-accent [&_a]:underline',
  '[&_strong]:font-semibold [&_b]:font-semibold',
  // A struck run reads in the muted text, as the strike of the editor does.
  '[&_del]:text-muted [&_s]:text-muted [&_strike]:text-muted',
  '[&_blockquote]:my-4 [&_blockquote]:text-muted',
  // An alert is a quote that states a tone, and the note surface draws the
  // same three colours for the five tones of GitHub. The title word states
  // which tone a person is reading.
  '[&_blockquote.notes-alert]:text-ink',
  '[&_blockquote[data-alert=note]]:border-accent [&_blockquote[data-alert=important]]:border-accent',
  '[&_blockquote[data-alert=tip]]:border-success',
  '[&_blockquote[data-alert=warning]]:border-danger [&_blockquote[data-alert=caution]]:border-danger',
  '[&_.notes-alert-title]:mb-1 [&_.notes-alert-title]:font-note-heading',
  '[&_blockquote[data-alert=note]_.notes-alert-title]:text-accent [&_blockquote[data-alert=important]_.notes-alert-title]:text-accent',
  '[&_blockquote[data-alert=tip]_.notes-alert-title]:text-success',
  '[&_blockquote[data-alert=warning]_.notes-alert-title]:text-danger [&_blockquote[data-alert=caution]_.notes-alert-title]:text-danger',
  // A code block is one card of the note: the chrome fill, the hairline of a
  // raised surface and the card radius, as `.cm-np-code-block-line` draws it.
  // The code inside it keeps the size of the block.
  // The label lies over the top of a figure, and the bare block padding is as
  // specific as the room of the shared figure recipe, so the figure states its
  // own top padding with a more specific selector.
  '[&_pre]:my-4 [&_pre]:rounded-lg [&_pre]:border [&_pre]:border-edge-subtle [&_pre]:bg-surface [&_pre]:px-4 [&_pre]:py-3 [&_figure.notes-code_pre]:pt-12 [&_pre]:font-mono [&_pre]:text-note-mono',
  // A code block is a figure with its language in a bar at the top of the
  // card, and the script of the page puts the copy action at the other end
  // of the bar, as `code-controls.ts` of the editor draws it.
  publishedCodeFigureClasses,
  // A code span is a word inside a sentence: the quietest tint and the small
  // radius of a hint, as `.cm-np-code` draws it.
  '[&_:not(pre)>code]:rounded-sm [&_:not(pre)>code]:bg-hover [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-hairline [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-note-mono',
  // The code colours: one class for each token of
  // `packages/markdown/src/code-tokens.ts`, one colour of the syntax group of
  // the theme for each, and a comment that leans.
  '[&_.notes-code-keyword]:text-syntax-keyword [&_.notes-code-string]:text-syntax-string [&_.notes-code-comment]:text-syntax-comment [&_.notes-code-comment]:italic',
  '[&_.notes-code-number]:text-syntax-number [&_.notes-code-tag]:text-syntax-tag [&_.notes-code-attribute]:text-syntax-attribute',
  '[&_.notes-code-punctuation]:text-syntax-punctuation [&_.notes-code-invalid]:text-danger',
  // The inline HTML, as `inlineHtmlRules` of the editor draws it. A key is a
  // hint with the divider edge. `noteProseClassName` draws a mark.
  '[&_kbd]:rounded-sm [&_kbd]:border [&_kbd]:border-edge-line [&_kbd]:bg-surface [&_kbd]:px-1 [&_kbd]:font-mono [&_kbd]:text-note-mono',
  // A subscript and a superscript take the script step and the keyword
  // offset of the editor, so neither moves its line, and small text the
  // small step.
  '[&_sub]:static [&_sub]:align-sub [&_sub]:text-note-script [&_sup]:static [&_sup]:align-super [&_sup]:text-note-script [&_small]:text-note-small',
  '[&_details]:my-4 [&_summary]:cursor-pointer [&_summary]:rounded-sm content-summary:focus-visible:focus-outline',
  // A diagram that the script of the page draws stands where its source stood.
  '[&_.notes-diagram]:my-4',
  '[&_.notes-video-title]:font-note-heading',
  '[&_img]:my-4 [&_img]:max-w-full [&_img]:rounded-lg',
  '[&_hr]:my-8 [&_hr]:border-edge-line',
  // A table is a grid that sizes to its text and scrolls on its own when it
  // cannot fit, as `.cm-np-table` draws it. The collapsed edges pass to the
  // rows, and a header cell takes the alignment of its column. Hairlines
  // separate the cells, and one stronger rule closes the header.
  'content-table-scroll:my-4 content-table-cell:max-w-table-cell content-table-cell:min-w-table-cell-min [&_table]:border-collapse [&_table]:text-note-mono',
  '[&_th]:border-b [&_th]:border-edge-line [&_th]:bg-surface [&_th]:px-3 [&_th]:py-2 [&_th]:text-start [&_th]:align-top [&_th]:font-note-heading [&_th]:text-strong',
  '[&_td]:border-b [&_td]:border-edge-subtle [&_:is(th,td)+:is(th,td)]:border-s [&_td+td]:border-s-edge-subtle [&_th+th]:border-s-transparent [&_td]:px-3 [&_td]:py-2 [&_td]:align-top',
  '[&_:is(th,td)[align=center]]:text-center [&_:is(th,td)[align=right]]:text-right [&_:is(th,td)[align=left]]:text-left',
].join(' ');

/**
 * The classes of the one heading that this server writes.
 *
 * It is the largest text of a published page, which is what the name of a
 * note is in the application, so it takes the step and the tracking of that
 * name.
 */
const pageHeadingClasses =
  'm-0 text-3xl font-semibold tracking-display text-strong';

/** The classes of one link that this server writes. */
export const linkClasses = 'text-accent underline';

/** The classes of the list of a folder link. */
const listClasses = 'flex flex-col gap-2 wrap-anywhere';

/** The classes of the folder of a note in that list. */
const folderClasses = 'text-secondary text-muted';

/** A heading and what it names, one section of a page. */
const sectionClasses = 'flex flex-col gap-6';

/** The heading of a page and the sentence under it. */
const headingGroupClasses = 'flex flex-col gap-2';

/** The classes of the report form. */
const formClasses = 'flex flex-col gap-4';

/** The classes of the password form, under the words of its page. */
const passwordFormClasses = 'flex max-w-sm flex-col items-start gap-4';

/** The classes of the password field and its label, as `TextField` sets them. */
const passwordFieldGroupClasses = 'flex w-full flex-col gap-2';
const accessFailureClasses = 'text-secondary text-danger';

/** The classes of the label above the password field. */
const labelClasses = 'text-label text-strong';

/** The classes of the group of reasons of the report form. */
const reasonGroupClasses = 'm-0 flex flex-col border-0 p-0';

/** The classes of one reason of the report form, a radio and its words. */
const reasonClasses =
  'flex min-h-11 cursor-pointer items-center gap-2 py-1 text-body text-strong';

/** The classes of the foot of a page, which holds the report link. */
export const footClasses = 'text-secondary text-muted';
const reportLinkClasses = `${linkClasses} inline-flex items-center coarse:h-touch-target`;

/** Static controls read the same React-free recipes as the application. */
export const publishedButtonClasses = staticButtonClasses;
export const publishedFieldClasses = staticFieldClasses;
export const publishedTextAreaClasses = staticTextAreaClasses;

/** The classes of the document frame, which the shell document also writes. */
export const bodyClasses =
  'm-0 bg-app font-sans text-body text-strong antialiased';

/** Every class name that this document writes, for the stylesheet test. */
export const publishedDocumentClasses: readonly string[] = [
  bodyClasses,
  publicLayout.gutter,
  publicLayout.container,
  pageClasses,
  gateClasses,
  gateHeadingClasses,
  gateHintClasses,
  pageHeadingClasses,
  noteBodyClasses,
  linkClasses,
  listClasses,
  folderClasses,
  formClasses,
  passwordFormClasses,
  passwordFieldGroupClasses,
  accessFailureClasses,
  labelClasses,
  reasonGroupClasses,
  reasonClasses,
  footClasses,
  reportLinkClasses,
  publishedButtonClasses,
  publishedFieldClasses,
  publishedTextAreaClasses,
].flatMap((group) => group.split(/\s+/).filter(Boolean));

/**
 * The `<title>` of every state of the page.
 *
 * It is the product name, also for an open note. A link preview
 * service can read the title when it finds no tag, and a message keeps what
 * it showed after a revocation, so the title names no note, no folder and no
 * page. The note body is the only place that shows the words of a note.
 */
export const publishedTitle = productName;

/** The classes of the main region of one state of the page. */
function mainClassesOf(view: PublishedPageView): string {
  if (view.kind === 'unavailable') return gateClasses;
  return pageClasses;
}

/** The heading and the one sentence of a page that shows no content. */
function gateHeading(heading: string, hint: string, extra = ''): string {
  return [
    `<div class="${headingGroupClasses}">`,
    `<h1 class="${gateHeadingClasses}">${escapeText(heading)}</h1>`,
    `<p class="${gateHintClasses}">${escapeText(hint)}</p>`,
    extra,
    '</div>',
  ].join('\n');
}

/** The main region of one state of the page. */
function mainOf(input: PublishedDocumentInput): string {
  const view = input.view;
  if (view.kind === 'unavailable')
    return gateHeading(unavailableSentence, unavailableHint);
  if (view.kind === 'locked')
    return passwordForm(input.formAction, input.accessFailed === true);
  if (view.kind === 'report')
    return reportForm(input.formAction, view.reasons, input.reportBackHref);
  if (view.kind === 'reported') return `<p>${escapeText(reportedSentence)}</p>`;
  if (view.kind === 'list') {
    if (view.notes.length === 0)
      return [
        `<div class="${sectionClasses}">`,
        `<h1 class="${pageHeadingClasses}">${escapeText(listHeading)}</h1>`,
        `<p>${escapeText(emptyListSentence)}</p>`,
        '</div>',
      ].join('\n');
    const items = view.notes
      .map(
        (note) =>
          `<li><a class="${linkClasses}" href="${escapeAttribute(note.href)}"><bdi>${escapeText(note.name)}</bdi></a>${note.folder === null ? '' : ` <span class="${folderClasses}">· <bdi>${escapeText(note.folder)}</bdi></span>`}</li>`,
      )
      .join('\n');
    return [
      `<div class="${sectionClasses}">`,
      `<h1 class="${pageHeadingClasses}">${escapeText(listHeading)}</h1>`,
      `<ul class="${listClasses}">`,
      items,
      '</ul>',
      '</div>',
    ].join('\n');
  }
  const back =
    view.listHref === null
      ? ''
      : `<p><a class="${linkClasses}" href="${escapeAttribute(view.listHref)}">${escapeText(listLinkWords)}</a></p>\n`;
  // An element with a direction of its own does not decide the direction of the
  // article, so a name in one script does not turn a text in another.
  const name =
    view.name === null ? '' : `<h1 dir="auto">${escapeText(view.name)}</h1>\n`;
  return `<div>${back}<article class="${noteBodyClasses}" dir="auto">${name}${view.body}</article></div>`;
}

/**
 * The password form.
 *
 * It holds no script, so it sends the form encoding of HTML to the address of
 * the page itself.
 *
 * The field is a text field and not a password field. The password belongs to
 * the link, so the browser of a reader must not fill in, or offer to save, the
 * password of an account on this host.
 */
function passwordForm(action: string, failed: boolean): string {
  return [
    `<div class="${sectionClasses}">`,
    gateHeading(
      lockedSentence,
      lockedHint,
      `<p class="${gateHintClasses}">${escapeText(lockedWarning)}</p>`,
    ),
    `<form class="${passwordFormClasses}" method="post" action="${escapeAttribute(action)}">`,
    `<div class="${passwordFieldGroupClasses}">`,
    `<label class="${labelClasses}" for="published-password">Password of the shared page</label>`,
    `<input class="${publishedFieldClasses}" id="published-password" name="password" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" autofocus required maxlength="512"${failed ? ' aria-invalid="true" aria-describedby="published-access-error"' : ''}>`,
    failed ? accessFailure() : '',
    '</div>',
    `<button class="${publishedButtonClasses}" type="submit">Open the page</button>`,
    '</form>',
    '</div>',
  ].join('\n');
}

function accessFailure(): string {
  return `<p id="published-access-error" class="${accessFailureClasses}" role="alert">${accessFailedMessage}</p>`;
}

/**
 * The report form.
 *
 * It holds no script, so it sends the form encoding of HTML to its own
 * address. The first reason is chosen at the start, so the form always sends
 * one reason of the fixed list.
 */
function reportForm(
  action: string,
  reasons: readonly ReportReason[],
  backHref: string | undefined,
): string {
  const choices = reasons
    .map(
      (reason, index) =>
        `<label class="${reasonClasses}"><input type="radio" name="reason" value="${escapeAttribute(reason)}"${index === 0 ? ' checked' : ''}>${escapeText(reportReasonWords[reason])}</label>`,
    )
    .join('\n');
  return [
    `<div class="${sectionClasses}">`,
    '<div>',
    backHref === undefined
      ? ''
      : `<a class="${reportLinkClasses}" href="${escapeAttribute(backHref)}">Back to shared page</a>`,
    `<h1 class="${pageHeadingClasses}">${escapeText(reportHeading)}</h1>`,
    '</div>',
    `<div class="${formClasses}">`,
    `<p>${escapeText(reportSentence)}</p>`,
    `<form class="${formClasses}" method="post" action="${escapeAttribute(action)}">`,
    `<fieldset class="${reasonGroupClasses}">`,
    `<legend class="${labelClasses}">Reason</legend>`,
    choices,
    '</fieldset>',
    `<label class="${labelClasses}" for="report-note">More details (optional)</label>`,
    `<textarea class="${publishedTextAreaClasses}" id="report-note" name="note" rows="4" maxlength="2000"></textarea>`,
    `<button class="${publishedButtonClasses}" type="submit">Send report</button>`,
    '</form>',
    '</div>',
    '</div>',
  ].join('\n');
}

/** The foot of a page of a live link, with its report link. */
function footOf(input: PublishedDocumentInput): string {
  const live = ['note', 'list', 'locked'].includes(input.view.kind);
  if (!live || input.reportHref === undefined || input.reportHref === null)
    return '';
  return `\n<div class="${footClasses}"><a class="${reportLinkClasses}" href="${escapeAttribute(input.reportHref)}">${escapeText(reportLinkWords)}</a></div>`;
}

/** Builds the whole document of one state of a published link. */
export function publishedDocument(input: PublishedDocumentInput): string {
  const styles = input.stylesheets
    .map(
      (href) => `<link rel="stylesheet" href="${escapeAttribute(href)}">\n    `,
    )
    .join('');
  // The script waits for the document, so it finds every placeholder, and it
  // is a file of the build: the page holds no inline script.
  const script =
    input.view.kind === 'note' &&
    input.pageScript !== undefined &&
    input.pageScript !== null
      ? `<script src="${escapeAttribute(input.pageScript)}" defer></script>\n    `
      : '';
  const preview =
    input.linkPreview === undefined || input.linkPreview === null
      ? ''
      : `${input.linkPreview}\n    `;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <link rel="icon" type="image/x-icon" sizes="16x16 32x32 48x48" href="/favicon.ico">
    <link rel="icon" type="image/svg+xml" href="/favicon.svg">
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex, nofollow">
    ${preview}<title>${escapeText(publishedTitle)}</title>
    ${styles}${script}</head>
  <body class="${bodyClasses}">
    ${input.view.kind === 'unavailable' ? '' : `<div class="${publicLayout.gutter}"><div class="${publicLayout.container}">`}
    <main class="${mainClassesOf(input.view)}">
${mainOf(input)}${footOf(input)}
    </main>
    ${input.view.kind === 'note' || input.view.kind === 'list' ? `<div class="${publicLayout.reading}">${renderPublicFooter({ ...input.footer, compactOnPhone: true })}</div>` : ''}
    ${input.view.kind === 'unavailable' ? '' : '</div></div>'}
  </body>
</html>
`;
}
