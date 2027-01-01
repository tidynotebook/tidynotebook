/** What the server lets out to Sentry beside the shared rules. */
import { appVersionPattern, isOperationalError } from '@tidynotebook/core';
import { logContextSchema, logEventCatalog } from '@tidynotebook/logging';
import { createScrubber } from '@tidynotebook/logging/sentry';
import { redactPath } from '../request-log.ts';

// A route segment that holds no value: a parameter such as `:noteId`, or a
// word of letters. A path with any other segment, such as an id, a token or
// encoded text, is not a template.
const templateSegment = /^(:[A-Za-z][A-Za-z0-9_]*|[a-z]+([-_.][a-z]+)*)?$/;

/** A path that can leave the process, or `null` when it can hold a value. */
function templatePath(rawPath: string): string | null {
  const path = rawPath.split('?')[0] ?? rawPath;
  const redacted = redactPath(path);
  if (redacted !== path) return redacted;
  return path.split('/').every((segment) => templateSegment.test(segment))
    ? path
    : null;
}

export const {
  scrubAttributes,
  scrubBreadcrumb,
  scrubEvent,
  scrubItem,
  scrubSpan,
  scrubSpanName,
  scrubTransport,
} = createScrubber({
  attributes: [
    'pool',
    'cause',
    'kind',
    'job',
    'http.status_class',
    'app_version',
    ...Object.values(logContextSchema).map((field) => field.attribute),
    ...Object.values(logEventCatalog).flatMap(
      (definition): readonly string[] => definition.fields,
    ),
  ],
  path: templatePath,
  release: /^core@[0-9a-f]{40}$/,
  buildForms: {
    [logContextSchema.release.attribute]: /^[0-9a-f]{40}$/,
    app_version: appVersionPattern,
  },
  faultCode: (error) =>
    isOperationalError(error)
      ? {
          code: error.fault ?? `storage_${error.kind}`,
          outage: error.fault !== null && error.fault !== 'query_timeout',
        }
      : null,
});
