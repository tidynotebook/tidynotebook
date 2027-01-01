/** The faults of a moment, which the same request can pass a little later. */

/** The server cannot do the work now. The answer is `storage_unavailable`. */
export class UnavailableNowError extends Error {}

export class ArchiveJobLeaseLostError extends UnavailableNowError {
  constructor() {
    super(
      'The server could not keep the space reserved for the import. Try again.',
    );
    this.name = 'ArchiveJobLeaseLostError';
  }
}

/** A return of to-dos that comes while the server takes others back. */
export class TaskReturnsBusyError extends UnavailableNowError {
  static readonly retryAfterSeconds = '5';

  constructor() {
    super('The server takes other tasks back now. Try again.');
    this.name = 'TaskReturnsBusyError';
  }
}

/** An image check that did not end in its time, because the server has much work. */
export class ImageCheckBusyError extends UnavailableNowError {
  constructor(detail: string) {
    super(detail);
    this.name = 'ImageCheckBusyError';
  }
}
