/**
 * The channel tag of a link: the place where somebody posted it, such as `hn`
 * in `/signup?ref=hn`. The visit of the public site and the new account both
 * report it, so the two counts compare.
 *
 * Anybody can write a link, so a tag counts only when it has the shape of an
 * analytics tag. A person with any other tag continues with none, because a
 * bad link must not stop a sign-up.
 */
import { analyticsTagPattern } from './model.ts';

/** The value of the event property when a sign-up has no tag. */
export const noSignUpRef = 'none';

/** The tag, or `null` for a value that is not one. */
export function readSignUpRef(value: unknown): string | null {
  return typeof value === 'string' && analyticsTagPattern.test(value)
    ? value
    : null;
}

/**
 * The tag as a person or a directory writes it. Some directories add a
 * `utm_source` of their own, such as `chatgpt.com` or `Product_Hunt`.
 */
function writtenTag(value: string | null): string | null {
  return readSignUpRef(value?.toLowerCase().replaceAll(/[._ ]/g, '-'));
}

/**
 * The tag of a link from the raw values of its query: its `ref`, or its
 * `utm_source` when it has no usable `ref`. The public site and the
 * application both read a link here, so one link has one tag everywhere.
 */
export function linkRef(link: {
  readonly ref: string | null;
  readonly utmSource: string | null;
}): string | null {
  return writtenTag(link.ref) ?? writtenTag(link.utmSource);
}
