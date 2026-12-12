import { z } from 'zod'
import { baoErrorPayloadSchema, baoResponseSchema, type BaoAuth } from './schemas'

export { normalizeMountPath, normalizeSubPath } from '../utils'

/**
 * Error thrown for every non-successful OpenBao HTTP response.
 *
 * The `errors` array mirrors the server's `errors` payload so callers can
 * inspect domain-specific failures (for example CAS conflicts).
 */
export class OpenBaoError extends Error {
  readonly status: number
  readonly errors: string[]
  readonly path: string

  constructor(status: number, errors: string[], path: string) {
    const summary = errors.length > 0 ? errors.join('; ') : `HTTP ${status}`
    super(`OpenBao error (${status}) at ${path}: ${summary}`)
    this.name = 'OpenBaoError'
    this.status = status
    this.errors = errors
    this.path = path
  }

  get isNotFound(): boolean {
    return this.status === 404
  }

  get isUnauthorized(): boolean {
    return this.status === 401
  }

  get isPermissionDenied(): boolean {
    return this.status === 403
  }

  get isCasConflict(): boolean {
    if (this.status !== 400) return false
    return this.errors.some(
      (msg) =>
        msg.toLowerCase().includes('check-and-set') || msg.toLowerCase().includes('cas parameter'),
    )
  }
}

export interface OpenBaoClientConfig {
  baseUrl?: string
  token?: string
  namespace?: string
  onUnauthorized?: () => void
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  contentType?: string
  acceptStatuses?: number[]
  headers?: Record<string, string>
}

export interface OpenBaoEnvelope<T> {
  data: T | null
  auth: BaoAuth | null
  leaseId: string
  leaseDuration: number
  renewable: boolean
  warnings: string[]
}

export interface RawResponse {
  status: number
  json: unknown
}

/**
 * Low-level OpenBao HTTP client.
 *
 * Handles URL construction, namespace/token headers, timeouts through the
 * platform fetch implementation, error/`onUnauthorized` semantics, envelope
 * parsing and Zod validation. Domain endpoint modules receive an instance of
 * this transport and never talk to `fetch` directly.
 */
export class OpenBaoTransport {
  private readonly baseUrl: string
  private readonly token?: string
  private readonly namespace?: string
  private readonly onUnauthorized?: () => void

  constructor(config: OpenBaoClientConfig = {}) {
    this.baseUrl = (config.baseUrl ?? '').replace(/\/$/, '')
    this.token = config.token
    this.namespace = config.namespace?.trim() || undefined
    this.onUnauthorized = config.onUnauthorized
  }

  /**
   * Encodes each path segment so user supplied values cannot escape their
   * intended path. Rejects `.` and `..` segments outright.
   */
  encodePathSegments(path: string, apiPathForError: string): string {
    const clean = path.replace(/^\/+|\/+$/g, '')
    if (!clean) return ''
    const segments = clean.split('/')
    for (const seg of segments) {
      if (seg === '.' || seg === '..') {
        throw new OpenBaoError(400, ['Invalid path segment'], apiPathForError)
      }
    }
    return segments.map((seg) => encodeURIComponent(seg)).join('/')
  }

  buildUrl(apiPath: string): string {
    const clean = apiPath.replace(/^\//, '')
    return `${this.baseUrl}/v1/${clean}`
  }

  private buildHeaders(init: RequestOptions): Record<string, string> {
    const headers: Record<string, string> = { ...init.headers }
    if (this.token) {
      headers['X-Vault-Token'] = this.token
    }
    if (this.namespace) {
      headers['X-Vault-Namespace'] = this.namespace
    }
    if (init.body !== undefined) {
      headers['Content-Type'] = init.contentType ?? 'application/json'
    }
    return headers
  }

  /**
   * Performs a raw fetch with OpenBao auth/namespace headers. Exposed so
   * endpoints that need exact control over the response body (wrapping,
   * CRL PEM download) do not duplicate header construction.
   */
  async fetch(apiPath: string, init: RequestOptions = {}): Promise<Response> {
    const { method = 'GET', body } = init
    return fetch(this.buildUrl(apiPath), {
      method,
      headers: this.buildHeaders(init),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  }

  async requestRaw(apiPath: string, init: RequestOptions = {}): Promise<RawResponse> {
    const res = await this.fetch(apiPath, init)

    const text = await res.text()
    let json: unknown = null
    if (text) {
      try {
        json = JSON.parse(text)
      } catch {
        json = { errors: [text] }
      }
    }

    const isAccepted = init.acceptStatuses?.includes(res.status) ?? false
    if (!res.ok && !isAccepted) {
      const parsedErr = baoErrorPayloadSchema.safeParse(json)
      const errors = parsedErr.success ? parsedErr.data.errors : []
      const isAuthCheckEndpoint =
        apiPath === 'auth/token/lookup-self' || apiPath === 'auth/token/renew-self'
      const hasTokenFailureMsg = errors.some((e) =>
        /invalid token|bad token|token expired/i.test(e),
      )
      if (
        res.status === 401 ||
        (res.status === 403 && (isAuthCheckEndpoint || hasTokenFailureMsg))
      ) {
        this.onUnauthorized?.()
      }
      throw new OpenBaoError(res.status, errors, apiPath)
    }

    return { status: res.status, json }
  }

  async requestEnvelope<T extends z.ZodType>(
    apiPath: string,
    dataSchema: T,
    init?: RequestOptions,
  ): Promise<OpenBaoEnvelope<z.infer<T>>> {
    const { json } = await this.requestRaw(apiPath, init)
    if (json === null) {
      return {
        data: null,
        auth: null,
        leaseId: '',
        leaseDuration: 0,
        renewable: false,
        warnings: [],
      }
    }

    const parsed = baoResponseSchema(dataSchema).parse(json)
    return {
      data: parsed.data ?? null,
      auth: parsed.auth ?? null,
      leaseId: parsed.lease_id ?? '',
      leaseDuration: parsed.lease_duration ?? 0,
      renewable: parsed.renewable ?? false,
      warnings: parsed.warnings ?? [],
    }
  }

  async requestVoid(apiPath: string, init?: RequestOptions): Promise<void> {
    await this.requestRaw(apiPath, init)
  }

  /**
   * Creates a transport scoped to another token while sharing the same
   * base URL and namespace. Used for single-use response-wrapping tokens.
   * Intentionally does not propagate `onUnauthorized` (matching the original
   * wrapping lookup/unwrap behaviour).
   */
  withToken(token: string): OpenBaoTransport {
    return new OpenBaoTransport({
      baseUrl: this.baseUrl,
      token: token.trim(),
      namespace: this.namespace,
    })
  }
}

export function encodeUtf8Base64(value: string): string {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  for (const b of bytes) {
    binary += String.fromCharCode(b)
  }
  return btoa(binary)
}

export function decodeUtf8Base64(b64: string): string {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new TextDecoder().decode(bytes)
}
