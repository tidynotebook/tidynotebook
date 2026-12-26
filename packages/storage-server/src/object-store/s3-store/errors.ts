import { S3ServiceException } from '@aws-sdk/client-s3';

/** Whether the service answered that the object or the upload is not there. */
export function isMissing(error: unknown): boolean {
  return (
    error instanceof S3ServiceException &&
    error.$metadata.httpStatusCode === 404
  );
}

/** A list that ended before its last name, so it proves nothing is absent. */
export class IncompleteListError extends Error {
  constructor() {
    super('Tidy Notebook: the object store ended a list too early.');
    this.name = 'IncompleteListError';
  }
}

/** A deletion of a group of objects that the store did not do in full. */
export class KeptObjectsError extends Error {
  readonly isRefused: boolean;

  constructor(codes: readonly (string | undefined)[]) {
    super('Tidy Notebook: the object store kept objects to remove.');
    this.name = 'KeptObjectsError';
    this.isRefused = codes.includes('AccessDenied');
  }
}

/**
 * Whether the key of the store may not ask this question. A wrong key and a
 * wrong clock have the status 403 too, and only the body of the answer tells
 * them apart. The answer about one object has no body, so its status decides.
 */
export function isRefusedObjectError(
  error: unknown,
  question: 'list' | 'size',
): boolean {
  if (error instanceof KeptObjectsError) return error.isRefused;
  return (
    error instanceof S3ServiceException &&
    error.$metadata.httpStatusCode === 403 &&
    (question === 'size' || error.name === 'AccessDenied')
  );
}

const temporaryObjectCodes = new Set([
  'EAGAIN',
  'EBUSY',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'EINTR',
  'ENETUNREACH',
  'EPIPE',
  'ESTALE',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'ERR_STREAM_PREMATURE_CLOSE',
]);

const temporaryS3Names = new Set([
  'RequestTimeout',
  'RequestTimeoutException',
  'SlowDown',
  'Throttling',
  'ThrottlingException',
  'TooManyRequestsException',
  'RequestLimitExceeded',
  'BandwidthLimitExceeded',
  'InternalError',
  'InternalFailure',
  'ServiceUnavailable',
  'ServiceUnavailableException',
]);

export class UnconfirmedMultipartAbort extends Error {}

export function isTemporaryObjectError(error: unknown): boolean {
  if (error instanceof UnconfirmedMultipartAbort) return true;
  if (error instanceof S3ServiceException) {
    const status = error.$metadata.httpStatusCode ?? 0;
    return (
      error.$retryable !== undefined ||
      temporaryS3Names.has(error.name) ||
      status === 408 ||
      status === 429 ||
      status >= 500
    );
  }
  return (
    error instanceof Error &&
    (error.name === 'TimeoutError' ||
      ('code' in error &&
        typeof error.code === 'string' &&
        temporaryObjectCodes.has(error.code)))
  );
}
