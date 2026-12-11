import { ApiError } from '../api/client';

/** Turns whatever went wrong into one plain sentence for the person. */
export function explainError(error: unknown, what: string): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Your session has ended. Reload the page to sign in again.';
    if (error.code === 'network') {
      return `${what} We couldn't reach the server. Check your connection and try again.`;
    }
    if (error.status === 404) {
      return `${what} It may have been changed in another window. Reload the page to see the latest.`;
    }
    return `${what} ${error.message}`;
  }
  return `${what} Please try again.`;
}
