import { ApiError } from './api';

/** Turns a failed request into a sentence for the fan. A 401 means the stored token is no longer valid. */
export function describeError(err: unknown, onUnauthorized: () => void): string {
  if (!(err instanceof ApiError)) return 'Something went wrong. Please try again.';
  if (err.status === 401 && err.code !== 'invalid_credentials') {
    onUnauthorized();
    return 'Your session expired. Please sign in again.';
  }
  if (err.status === 429) {
    const wait = err.retryAfter ? ` Try again in ${err.retryAfter}s.` : '';
    return `You are going too fast.${wait}`;
  }
  return err.message;
}
