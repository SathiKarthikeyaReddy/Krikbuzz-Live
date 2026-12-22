import { describe, expect, it } from 'vitest';
import { bucketForRuns, scorePrediction, type Bucket } from './buckets.js';

describe('bucketForRuns', () => {
  it.each([
    [0, '0-5'],
    [5, '0-5'],
    [6, '6-10'],
    [10, '6-10'],
    [11, '11+'],
    [36, '11+'],
  ])('puts %i runs in %s', (runs, bucket) => {
    expect(bucketForRuns(runs)).toBe(bucket);
  });
});

describe('scorePrediction', () => {
  it.each<[Bucket, number, number]>([
    ['0-5', 3, 10],
    ['6-10', 8, 10],
    ['11+', 14, 10],
    ['0-5', 7, 3],
    ['6-10', 2, 3],
    ['6-10', 12, 3],
    ['11+', 9, 3],
    ['0-5', 11, 0],
    ['11+', 0, 0],
  ])('predicting %s when the over had %i runs scores %i', (bucket, runs, points) => {
    expect(scorePrediction(bucket, runs)).toBe(points);
  });
});
