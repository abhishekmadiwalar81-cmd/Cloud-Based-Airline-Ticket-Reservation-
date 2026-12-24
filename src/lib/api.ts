import { auth } from './firebase.ts';

// Custom session token stays strictly in JS memory (never stored in localStorage/sessionStorage).
let memorySessionToken: string | null = null;

export function setMemorySessionToken(token: string | null) {
  memorySessionToken = token;
}

export function getMemorySessionToken(): string | null {
  return memorySessionToken;
}

async function resolveBearerToken(): Promise<string | null> {
  if (memorySessionToken) return memorySessionToken;
  try {
    await auth.authStateReady();
    if (auth.currentUser) {
      return await auth.currentUser.getIdToken();
    }
  } catch {
    return null;
  }
  return null;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: unknown;

  constructor(message: string, status: number, code?: string, data?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function apiRequest<T = unknown>(
  path: string,
  options: RequestInit & { requireAuth?: boolean } = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const token = await resolveBearerToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  } else if (options.requireAuth) {
    throw new ApiError('Please sign in to continue.', 401, 'UNAUTHORIZED');
  }

  const response = await fetch(`/api/v1${path}`, {
    ...options,
    headers,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      (payload as { error?: string; message?: string }).error ||
        (payload as { message?: string }).message ||
        `Request failed (${response.status})`,
      response.status,
      (payload as { code?: string }).code,
      payload,
    );
  }
  return payload as T;
}
