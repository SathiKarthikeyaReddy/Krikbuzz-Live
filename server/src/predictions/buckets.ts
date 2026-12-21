export const BUCKETS = ['0-5', '6-10', '11+'] as const;
export type Bucket = (typeof BUCKETS)[number];

export const POINTS_EXACT = 10;
export const POINTS_ADJACENT = 3;

/** The bucket a total of runs in one over falls into. */
export function bucketForRuns(runs: number): Bucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/** 10 for the right bucket, 3 for the bucket next to it, otherwise 0. */
export function scorePrediction(predicted: Bucket, actualRuns: number): number {
  const distance = Math.abs(
    BUCKETS.indexOf(predicted) - BUCKETS.indexOf(bucketForRuns(actualRuns)),
  );
  if (distance === 0) return POINTS_EXACT;
  return distance === 1 ? POINTS_ADJACENT : 0;
}
