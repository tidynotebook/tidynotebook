/** Count ranges, so an event never carries an exact count of private data. */
export const countBuckets = ['0', '1', '2-10', '11-100', '101+'] as const;

export type CountBucket = (typeof countBuckets)[number];

/** A count that is not a finite number counts as `0`. */
export function countBucket(count: number): CountBucket {
  if (!Number.isFinite(count) || count <= 0) return '0';
  if (count === 1) return '1';
  if (count <= 10) return '2-10';
  if (count <= 100) return '11-100';
  return '101+';
}

/** Size ranges of a file. */
export const sizeBuckets = ['<100KB', '<1MB', '<10MB', '10MB+'] as const;

export type SizeBucket = (typeof sizeBuckets)[number];

/** A size that is not a finite number counts as the smallest range. */
export function sizeBucket(bytes: number): SizeBucket {
  if (!Number.isFinite(bytes) || bytes < 100_000) return '<100KB';
  if (bytes < 1_000_000) return '<1MB';
  if (bytes < 10_000_000) return '<10MB';
  return '10MB+';
}
