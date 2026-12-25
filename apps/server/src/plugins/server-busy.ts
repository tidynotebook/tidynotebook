/** Work that the server could not do now. The same request can go later. */
export class ServerBusyError extends Error {
  constructor(detail = 'The server is busy. Try again.') {
    super(detail);
    this.name = 'ServerBusyError';
  }
}

export class ArchiveJobLeaseLostError extends ServerBusyError {
  constructor() {
    super(
      'The server could not keep the space reserved for the import. Try again.',
    );
    this.name = 'ArchiveJobLeaseLostError';
  }
}
