/**
 * The one place the browser talks to the API.
 *  • Adds the access token (kept in memory only — never in localStorage, where XSS could read it).
 *  • On 401, silently calls /auth/refresh once (using the httpOnly cookie) and retries the request.
 *  • Turns error responses into ApiError with the server's stable `code`.
 */
import type { ApiErrorBody, AuthResponse, ErrorCode } from "@campuspass/shared";

// Relative by default: requests go to this site and Next.js forwards them to the API (see next.config.ts).
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "/api/v1";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | "NETWORK",
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }

  /** Field-level messages from a VALIDATION_FAILED response, keyed by field path. */
  get fieldErrors(): Record<string, string> {
    const list = (this.details as { fieldErrors?: { path: string; message: string }[] } | undefined)?.fieldErrors;
    return Object.fromEntries((list ?? []).map((f) => [f.path, f.message]));
  }
}

let accessToken: string | null = null;
let onSessionChange: ((auth: AuthResponse | null) => void) | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}
export function subscribeSession(fn: (auth: AuthResponse | null) => void) {
  onSessionChange = fn;
}

let refreshing: Promise<AuthResponse | null> | null = null;

/** Single-flight refresh: if 5 requests get a 401 together, only ONE refresh call is made. */
export function refreshSession(): Promise<AuthResponse | null> {
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${API_URL}/auth/refresh`, { method: "POST", credentials: "include" });
      if (!res.ok) {
        setAccessToken(null);
        onSessionChange?.(null);
        return null;
      }
      const auth = (await res.json()) as AuthResponse;
      setAccessToken(auth.accessToken);
      onSessionChange?.(auth);
      return auth;
    } catch {
      return null;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  /** FormData for file uploads (sent as multipart). */
  form?: FormData;
}

export async function api<T>(path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
  const headers: Record<string, string> = { ...opts.headers };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: opts.method ?? "GET",
      headers,
      body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      credentials: "include",
    });
  } catch {
    throw new ApiError(0, "NETWORK", "Can't reach CampusPass right now. Check your connection and try again.");
  }

  if (res.status === 401 && !retried && !path.startsWith("/auth/")) {
    const auth = await refreshSession();
    if (auth) return api<T>(path, opts, true);
  }
  if (res.status === 204) return undefined as T;

  const data = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, err?.code ?? "INTERNAL", err?.message ?? "Something went wrong", err?.details);
  }
  return data as T;
}

/** A random key per form submission, so a double-click or retry can't register twice. */
export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}
