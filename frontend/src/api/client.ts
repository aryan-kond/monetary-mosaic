/** The backend is reached through the same address as the app, so its cookies stay same-site. */
const API_BASE = '/api';

export interface ApiFailure {
  code: string;
  message: string;
  fields?: Record<string, string>;
  retryAfterSeconds?: number;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: Record<string, string>;
  readonly retryAfterSeconds?: number;

  constructor(status: number, failure: ApiFailure) {
    super(failure.message);
    this.name = 'ApiError';
    this.status = status;
    this.code = failure.code;
    this.fields = failure.fields ?? {};
    this.retryAfterSeconds = failure.retryAfterSeconds;
  }
}

const isStringRecord = (value: unknown): value is Record<string, string> =>
  typeof value === 'object' &&
  value !== null &&
  Object.values(value).every((item) => typeof item === 'string');

function readFailure(data: unknown): ApiFailure | null {
  if (typeof data !== 'object' || data === null || !('error' in data)) return null;
  const error = (data as { error: unknown }).error;
  if (typeof error !== 'object' || error === null) return null;
  const { code, message, fields, retryAfterSeconds } = error as Record<string, unknown>;
  if (typeof code !== 'string' || typeof message !== 'string') return null;
  return {
    code,
    message,
    fields: isStringRecord(fields) ? fields : undefined,
    retryAfterSeconds: typeof retryAfterSeconds === 'number' ? retryAfterSeconds : undefined,
  };
}

function fallbackFailure(status: number, retryAfterHeader: string | null): ApiFailure {
  if (status === 401) return { code: 'unauthorized', message: 'You need to sign in.' };
  if (status === 429) {
    const seconds = Number(retryAfterHeader);
    return {
      code: 'too_many_attempts',
      message: 'Too many attempts. Please wait a moment and try again.',
      retryAfterSeconds: Number.isFinite(seconds) && seconds > 0 ? seconds : undefined,
    };
  }
  if (status >= 500) {
    return {
      code: 'server',
      message: 'Something went wrong on our side. Please try again in a moment.',
    };
  }
  return { code: 'request_failed', message: 'The request could not be completed.' };
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
}

export async function request<T>(
  path: string,
  { method = 'GET', body }: RequestOptions = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        'X-Requested-With': 'monetary-mosaic',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, {
      code: 'network',
      message: "We couldn't reach the server. Check your connection and try again.",
    });
  }

  if (response.status === 204) return undefined as T;

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // The body was empty or not JSON. The status still tells us what happened.
  }

  if (!response.ok) {
    throw new ApiError(
      response.status,
      readFailure(data) ?? fallbackFailure(response.status, response.headers.get('Retry-After')),
    );
  }
  return data as T;
}
