/*
 * Small typed wrapper around fetch for the Claimsflow API.
 *
 * - Prefixes VITE_API_URL and attaches "Authorization: Token <key>".
 * - Parses the API's error shapes into one ApiError:
 *     {"detail": "..."}                         DRF: auth, permission, 404, 405
 *     {"error": "code", "message": "...", ...}  database / stored-procedure rules
 *     {"field": ["msg", ...], ...}              request-body validation
 *     {"non_field_errors": ["..."]}             e.g. bad login
 * - On 401 it calls the registered unauthorized handler (AuthContext logs out).
 */

const API_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000').replace(/\/+$/, '')

let authToken: string | null = null
let onUnauthorized: (() => void) | null = null

/** AuthContext keeps this in sync with its state. */
export function setAuthToken(token: string | null): void {
  authToken = token
}

/** Called once when a request with a token comes back 401. */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler
}

export class ApiError extends Error {
  readonly status: number
  /** Machine-readable code: the API's `error` field, or one we derive. */
  readonly code: string
  /** Per-field validation messages, when the body had bad fields. */
  readonly fieldErrors: Record<string, string[]>
  /** The raw parsed body, for anything unusual. */
  readonly body: unknown

  constructor(
    status: number,
    code: string,
    message: string,
    fieldErrors: Record<string, string[]> = {},
    body: unknown = null,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fieldErrors = fieldErrors
    this.body = body
  }
}

export function isApiError(err: unknown): err is ApiError {
  return err instanceof ApiError
}

const STATUS_CODES: Record<number, string> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  405: 'method_not_allowed',
  409: 'conflict',
  422: 'business_rule_violation',
}

function toApiError(status: number, body: unknown): ApiError {
  const fallbackCode = STATUS_CODES[status] ?? (status >= 500 ? 'server_error' : 'http_error')

  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const obj = body as Record<string, unknown>

    // Database / stored-procedure error: {error, message, mysql_errno}
    if (typeof obj.error === 'string') {
      const message = typeof obj.message === 'string' ? obj.message : obj.error
      return new ApiError(status, obj.error, message, {}, body)
    }

    // DRF: {detail}
    if (typeof obj.detail === 'string') {
      return new ApiError(status, fallbackCode, obj.detail, {}, body)
    }

    // Validation: {field: [messages]} (incl. non_field_errors)
    const fieldErrors: Record<string, string[]> = {}
    for (const [key, value] of Object.entries(obj)) {
      if (Array.isArray(value) && value.every((v) => typeof v === 'string')) {
        fieldErrors[key] = value as string[]
      }
    }
    if (Object.keys(fieldErrors).length > 0) {
      const general = fieldErrors.non_field_errors
      const message = general?.[0] ?? 'Some fields need attention.'
      return new ApiError(status, general ? fallbackCode : 'validation_error', message, fieldErrors, body)
    }
  }

  const message =
    status >= 500
      ? 'The server ran into a problem. Please try again.'
      : `Request failed (${status}).`
  return new ApiError(status, fallbackCode, message, {}, body)
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  /** JSON-serialised as the request body. */
  body?: unknown
  /** Query-string parameters; undefined/null values are skipped. */
  params?: Record<string, string | number | undefined | null>
  /** Send without the token (only for POST /api/auth/token/). */
  anonymous?: boolean
  signal?: AbortSignal
}

/** Call the API. `path` is relative to the API root, e.g. "/api/claims/". */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, params, anonymous = false, signal } = options

  let url = `${API_URL}${path}`
  if (params) {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) qs.set(k, String(v))
    }
    const s = qs.toString()
    if (s) url += `?${s}`
  }

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const sentToken = !anonymous && authToken ? authToken : null
  if (sentToken) headers.Authorization = `Token ${sentToken}`

  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new ApiError(0, 'network_error', 'Could not reach the Claimsflow server. Is the API running?')
  }

  const text = await res.text()
  let parsed: unknown = null
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = text
    }
  }

  if (!res.ok) {
    const error = toApiError(res.status, parsed)
    // Only a token we actually sent can be "expired"; ignore stale responses.
    if (res.status === 401 && sentToken && sentToken === authToken) onUnauthorized?.()
    throw error
  }

  return parsed as T
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'POST', body }),
}
