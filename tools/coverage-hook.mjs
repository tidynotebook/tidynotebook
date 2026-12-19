import { registerHooks } from 'node:module';
import { measuredUrl, readUrl } from './coverage-sources.mjs';

/** @type {Map<string, string>} */
const measured = new Map();

registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    if (
      !resolved.url.startsWith('file:') ||
      resolved.url.includes('/node_modules/')
    )
      return resolved;
    const url =
      measured.get(resolved.url) ?? measuredUrl(resolved.url, readUrl);
    measured.set(resolved.url, url);
    return url === resolved.url
      ? resolved
      : { ...resolved, url, format: undefined };
  },
});
