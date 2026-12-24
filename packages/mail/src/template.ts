/** Shared HTML and plain text email layout. */
import { productName } from '@tidynotebook/core';
import { emailLogoCids } from './logo.ts';

/**
 * The colors of email. The button stays black and white like the mark above it,
 * because a mail client can change a color in its dark mode.
 */
export const emailPalettes = {
  light: {
    background: '#ffffff',
    text: '#37352f',
    textStrong: '#191917',
    textMuted: '#67655f',
    accentFill: '#1a1917',
    accentOnFill: '#ffffff',
  },
  dark: {
    background: '#191919',
    text: '#d0cfcc',
    textStrong: '#f5f4f2',
    textMuted: '#a5a39e',
    accentFill: '#ececea',
    accentOnFill: '#141414',
  },
} as const;

/** All content is plain text. The renderer owns every HTML element. */
export type EmailContent = {
  readonly heading: string;
  readonly preview: string;
  readonly paragraphs: readonly string[];
  readonly details?: readonly (readonly [label: string, value: string])[];
  readonly guidance?: string;
  readonly action?: { readonly label: string; readonly url: string };
  readonly note?: string;
};

/** Escape text and quoted attribute values, including configured values. */
export function escapeEmail(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

/** Refuse active schemes and credentials before a value becomes a link. */
export function emailUrl(value: string): string {
  const url = new URL(value);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error('Email links need an http or https address with no user.');
  return value;
}

const light = emailPalettes.light;
const dark = emailPalettes.dark;
const ruleColor = { light: '#d9d7d1', dark: '#454545' };
const linkColor = { light: '#185ab1', dark: '#89b7fa' };
const font = 'font-family:Arial,Helvetica,sans-serif;';
const wrap =
  'overflow-wrap:anywhere;word-wrap:break-word;word-break:break-word;';
const present =
  'role="presentation" cellpadding="0" cellspacing="0" border="0"';
const darkRules = [
  ['.page', `background-color:${dark.background}`],
  ['.rule', `border-color:${ruleColor.dark}`],
  ['.text', `color:${dark.text}`],
  ['.strong', `color:${dark.textStrong}`],
  ['.muted', `color:${dark.textMuted}`],
  ['a,.link', `color:${linkColor.dark}`],
  [
    '.button',
    `background-color:${dark.accentFill};border-color:currentColor;color:${dark.accentOnFill}`,
  ],
  ['.logo-light', 'display:none'],
  ['.logo-dark', 'display:inline-block'],
] as const;

function darkCss(prefix = ''): string {
  return darkRules
    .map(
      ([selector, declarations]) =>
        `${selector
          .split(',')
          .map((name) => `${prefix}${name}`)
          .join(
            ',',
          )}{${declarations.split(';').join('!important;')}!important}`,
    )
    .join('\n');
}

function paragraph(
  value: string,
  tone: 'text' | 'strong' | 'muted' = 'text',
  style = '',
): string {
  const color = {
    text: light.text,
    strong: light.textStrong,
    muted: light.textMuted,
  }[tone];
  return `<p class="${tone}" style="margin:0;${font}font-size:16px;line-height:25px;color:${color};${wrap}${style}">${value}</p>`;
}

function link(url: string, label: string, style = ''): string {
  return `<a class="link" href="${escapeEmail(url)}" style="color:${linkColor.light};text-decoration:underline;${wrap}${style}">${escapeEmail(label)}</a>`;
}

function logo(appearance: keyof typeof emailLogoCids): string {
  const hidden =
    appearance === 'dark'
      ? 'display:none;mso-hide:all'
      : 'display:inline-block';
  return `<img class="logo-${appearance}" src="cid:${emailLogoCids[appearance]}" alt="" width="24" height="24" style="width:24px;height:24px;border:0;vertical-align:middle;margin-right:7px;${hidden}">`;
}

function detailRows(details: NonNullable<EmailContent['details']>): string {
  return `<table ${present} width="100%" style="width:100%;table-layout:fixed">${details
    .map(
      ([label, value]) =>
        `<tr><td class="rule" width="38%" valign="top" style="padding:11px 12px 11px 0;border-top:1px solid ${ruleColor.light};${wrap}">${paragraph(escapeEmail(label), 'muted', 'font-size:14px;line-height:21px;')}</td>
    <td class="rule" width="62%" valign="top" style="padding:11px 0;border-top:1px solid ${ruleColor.light};${wrap}">${paragraph(escapeEmail(value), 'strong', 'font-size:15px;line-height:21px;font-weight:bold;')}</td></tr>`,
    )
    .join('')}</table>`;
}

function actionButton(url: string, label: string): string {
  // Word-based Outlook uses the conditional spaces for padding inside the link.
  return `<table ${present} class="button-table"><tr><td>
<a class="button" href="${escapeEmail(url)}" style="display:inline-block;background-color:${light.accentFill};border:1px solid ${light.accentFill};border-color:currentColor;border-radius:5px;color:${light.accentOnFill};${font}font-weight:bold;font-size:16px;line-height:22px;padding:12px 19px;mso-padding-alt:0;text-align:center;text-decoration:none;${wrap}"><!--[if mso]><i hidden style="mso-font-width:100%;mso-text-raise:24pt">&emsp;</i><span style="mso-text-raise:50%;"><![endif]--><span>${escapeEmail(label)}</span><!--[if mso]></span><i hidden style="mso-font-width:100%">&emsp;&#8203;</i><![endif]--></a>
</td></tr></table>`;
}

function row(value: string, paddingTop: number): string {
  return `<tr><td style="padding-top:${paddingTop}px;${wrap}">${value}</td></tr>`;
}

/** One value supplies the content of both alternatives. No file is loaded. */
export function renderEmail(input: {
  readonly origin: string;
  readonly supportUrl?: string | null;
  readonly subject: string;
  readonly content: EmailContent;
}): { readonly html: string; readonly text: string } {
  const { action, details, guidance, heading, note, paragraphs, preview } =
    input.content;
  const origin = new URL(emailUrl(input.origin));
  const url = action ? emailUrl(action.url) : null;
  if (url !== null && new URL(url).origin !== origin.origin)
    throw new Error('The email action must belong to the installation.');
  const supportUrl = input.supportUrl ? emailUrl(input.supportUrl) : null;
  const signature = `Sent by ${productName} at ${origin.host}.`;
  const e = escapeEmail;
  const text =
    [
      heading,
      ...paragraphs,
      details?.map(([label, value]) => `${label}\n${value}`).join('\n\n'),
      guidance,
      action ? `${action.label}\n${action.url}` : null,
      note,
      signature,
      supportUrl ? `Get support\n${supportUrl}` : null,
    ]
      .filter(Boolean)
      .join('\n\n') + '\n';

  const body = [
    ...paragraphs.map((value, index) =>
      row(paragraph(e(value)), index === 0 ? 15 : 0),
    ),
    details?.length ? row(detailRows(details), 20) : '',
    guidance ? row(paragraph(e(guidance)), 16) : '',
    action && url !== null ? row(actionButton(url, action.label), 23) : '',
    note
      ? row(paragraph(e(note), 'muted', 'font-size:15px;line-height:23px;'), 14)
      : '',
  ].join('\n');
  const fallback =
    url === null
      ? ''
      : [
          paragraph(
            'If the button does not work, copy this link into your browser.',
            'muted',
            'font-size:13px;line-height:20px;',
          ),
          paragraph(
            link(url, url, 'word-break:break-all;'),
            'muted',
            'margin-top:3px;font-size:13px;line-height:20px;',
          ),
        ].join('\n');
  const help =
    supportUrl === null ? '' : ` &middot; ${link(supportUrl, 'Get support')}`;

  const html = `<!doctype html>
<html lang="en" dir="ltr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><meta name="x-apple-disable-message-reformatting"><meta name="format-detection" content="telephone=no,date=no,address=no,email=no"><title>${e(input.subject)}</title>
<style>
:root{color-scheme:light dark;supported-color-schemes:light dark}
body{margin:0;padding:0}
a,.link{color:${linkColor.light}!important}
.button{color:${light.accentOnFill}!important}
@media screen and (max-width:480px){.shell{padding:20px 12px!important}.content{padding:9px 8px!important}.heading{font-size:30px!important;line-height:35px!important}.button-table{width:100%!important}.button{display:block!important}}
@media (prefers-color-scheme:dark){${darkCss()}}
</style><style>${darkCss('[data-ogsc] ')}
${darkCss('[data-ogsb] ')}</style></head>
<body class="page" bgcolor="${light.background}" style="margin:0;padding:0;background-color:${light.background}">
<div aria-hidden="true" style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all">${e(preview)}${'&#847;&zwnj;&nbsp;'.repeat(32)}</div>
<table ${present} width="100%" class="page" bgcolor="${light.background}" style="width:100%;background-color:${light.background};table-layout:fixed"><tr><td align="center" class="shell" style="padding:39px 14px">
<!--[if mso]><table ${present} width="592"><tr><td><![endif]-->
<table ${present} width="100%" style="width:100%;max-width:592px;table-layout:fixed"><tr><td class="content" style="padding:12px 16px 10px;${wrap}">
<table ${present} width="100%" style="width:100%;table-layout:fixed">
<tr><td class="strong" style="padding-bottom:32px;${font}font-weight:bold;font-size:16px;line-height:24px;color:${light.textStrong}">${logo('light')}${logo('dark')}<span style="vertical-align:middle;text-transform:lowercase">${e(productName)}</span></td></tr>
<tr><td style="${wrap}"><h1 class="heading strong" style="margin:0;${font}font-weight:bold;font-size:34px;line-height:40px;color:${light.textStrong};${wrap}">${e(heading)}</h1></td></tr>
${body}
<tr><td style="padding-top:28px">
<table ${present} width="100%" style="width:100%;table-layout:fixed"><tr><td class="rule" style="padding-top:16px;border-top:1px solid ${ruleColor.light};${wrap}">
${fallback}
${paragraph(e(signature) + help, 'muted', `${url === null ? '' : 'margin-top:14px;'}font-size:13px;line-height:20px;`)}
</td></tr></table></td></tr>
</table></td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
  return { html, text };
}
