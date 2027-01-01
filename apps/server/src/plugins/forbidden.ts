/** The refusals of an actor that is known but may not do what it asks. */
import type { ProblemCode } from './problem-codes.ts';

/**
 * The actor is known but may not perform the operation.
 *
 * A denied role and a denied rule such as the removal of the last owner both
 * use this failure, so an answer never discloses which of the two applied.
 */
export class ForbiddenError extends Error {
  readonly code: ProblemCode = 'forbidden';

  constructor(detail = 'The actor may not perform this operation.') {
    super(detail);
    this.name = 'ForbiddenError';
  }
}

/** The key is read-only, and the list of `packages/core` does not name the
 * operation. */
export class ReadOnlyKeyError extends ForbiddenError {
  override readonly code = 'read_only_key';

  constructor() {
    super(
      'This API key can only read notes and to-dos. Use a key that can also change them. Nothing was changed.',
    );
    this.name = 'ReadOnlyKeyError';
  }
}
