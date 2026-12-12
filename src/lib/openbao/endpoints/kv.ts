import { z } from 'zod'
import {
  baoErrorPayloadSchema,
  kvListDataSchema,
  kvReadDataSchema,
  kvReadMetadataSchema,
  kvWriteResultSchema,
  type KvMetadata,
  type KvReadSecret,
  type KvSecretVersionInfo,
} from '../schemas'
import {
  OpenBaoError,
  normalizeMountPath,
  normalizeSubPath,
  type OpenBaoTransport,
} from '../transport'

// ---------------------------------------------------------------------------
// KV v2 data plane
// ---------------------------------------------------------------------------

export async function listKvKeys(
  transport: OpenBaoTransport,
  mount: string,
  subPath = '',
): Promise<string[]> {
  const cleanMount = transport.encodePathSegments(normalizeMountPath(mount), `${mount}/metadata`)
  const cleanPath = transport.encodePathSegments(
    normalizeSubPath(subPath),
    `${mount}/metadata/${subPath}`,
  )
  const target = cleanPath
    ? `${cleanMount}/metadata/${cleanPath}?list=true`
    : `${cleanMount}/metadata?list=true`
  try {
    const res = await transport.requestEnvelope(target, kvListDataSchema)
    return res.data?.keys ?? []
  } catch (err) {
    if (err instanceof OpenBaoError && err.isNotFound) return []
    throw err
  }
}

export async function readKvSecret(
  transport: OpenBaoTransport,
  mount: string,
  subPath: string,
  version?: number,
): Promise<KvReadSecret> {
  const cleanMount = transport.encodePathSegments(normalizeMountPath(mount), `${mount}/data`)
  const cleanPath = transport.encodePathSegments(
    normalizeSubPath(subPath),
    `${mount}/data/${subPath}`,
  )
  const qs = version !== undefined ? `?version=${version}` : ''
  const res = await transport.requestEnvelope(
    `${cleanMount}/data/${cleanPath}${qs}`,
    kvReadDataSchema,
  )
  if (!res.data) {
    throw new OpenBaoError(404, ['Secret not found'], `${cleanMount}/data/${cleanPath}`)
  }
  return res.data
}

export async function readKvMetadata(
  transport: OpenBaoTransport,
  mount: string,
  subPath: string,
): Promise<KvMetadata | null> {
  const cleanMount = transport.encodePathSegments(normalizeMountPath(mount), `${mount}/metadata`)
  const cleanPath = transport.encodePathSegments(
    normalizeSubPath(subPath),
    `${mount}/metadata/${subPath}`,
  )
  try {
    const res = await transport.requestEnvelope(
      `${cleanMount}/metadata/${cleanPath}`,
      kvReadMetadataSchema,
    )
    return res.data
  } catch (err) {
    if (err instanceof OpenBaoError && (err.isNotFound || err.isPermissionDenied)) {
      return null
    }
    throw err
  }
}

export async function writeKvSecret(
  transport: OpenBaoTransport,
  params: {
    mount: string
    path: string
    data: Record<string, string>
    cas?: number
  },
): Promise<KvSecretVersionInfo> {
  const cleanMount = transport.encodePathSegments(
    normalizeMountPath(params.mount),
    `${params.mount}/data`,
  )
  const cleanPath = transport.encodePathSegments(
    normalizeSubPath(params.path),
    `${params.mount}/data/${params.path}`,
  )
  const res = await transport.requestEnvelope(
    `${cleanMount}/data/${cleanPath}`,
    kvWriteResultSchema,
    {
      method: 'POST',
      body: {
        data: params.data,
        ...(params.cas !== undefined ? { options: { cas: params.cas } } : {}),
      },
    },
  )
  if (!res.data) {
    throw new OpenBaoError(500, ['Empty KV write response'], `${cleanMount}/data/${cleanPath}`)
  }
  return res.data
}

export async function patchKvSecret(
  transport: OpenBaoTransport,
  params: {
    mount: string
    path: string
    data: Record<string, string | null>
    cas?: number
  },
): Promise<KvSecretVersionInfo> {
  const cleanMount = transport.encodePathSegments(
    normalizeMountPath(params.mount),
    `${params.mount}/data`,
  )
  const cleanPath = transport.encodePathSegments(
    normalizeSubPath(params.path),
    `${params.mount}/data/${params.path}`,
  )
  const res = await transport.requestEnvelope(
    `${cleanMount}/data/${cleanPath}`,
    kvWriteResultSchema,
    {
      method: 'PATCH',
      contentType: 'application/merge-patch+json',
      body: {
        data: params.data,
        ...(params.cas !== undefined ? { options: { cas: params.cas } } : {}),
      },
    },
  )
  if (!res.data) {
    throw new OpenBaoError(500, ['Empty KV patch response'], `${cleanMount}/data/${cleanPath}`)
  }
  return res.data
}

export async function updateKvMetadata(
  transport: OpenBaoTransport,
  params: {
    mount: string
    path: string
    customMetadata?: Record<string, string | null>
    maxVersions?: number
    casRequired?: boolean
  },
): Promise<void> {
  const cleanMount = transport.encodePathSegments(
    normalizeMountPath(params.mount),
    `${params.mount}/metadata`,
  )
  const cleanPath = transport.encodePathSegments(
    normalizeSubPath(params.path),
    `${params.mount}/metadata/${params.path}`,
  )
  await transport.requestVoid(`${cleanMount}/metadata/${cleanPath}`, {
    method: 'POST',
    body: {
      ...(params.customMetadata !== undefined ? { custom_metadata: params.customMetadata } : {}),
      ...(params.maxVersions !== undefined ? { max_versions: params.maxVersions } : {}),
      ...(params.casRequired !== undefined ? { cas_required: params.casRequired } : {}),
    },
  })
}

export async function deleteKvVersions(
  transport: OpenBaoTransport,
  mount: string,
  path: string,
  versions: number[],
): Promise<void> {
  const cleanMount = transport.encodePathSegments(normalizeMountPath(mount), `${mount}/delete`)
  const cleanPath = transport.encodePathSegments(normalizeSubPath(path), `${mount}/delete/${path}`)
  await transport.requestVoid(`${cleanMount}/delete/${cleanPath}`, {
    method: 'POST',
    body: { versions },
  })
}

export async function undeleteKvVersions(
  transport: OpenBaoTransport,
  mount: string,
  path: string,
  versions: number[],
): Promise<void> {
  const cleanMount = transport.encodePathSegments(normalizeMountPath(mount), `${mount}/undelete`)
  const cleanPath = transport.encodePathSegments(
    normalizeSubPath(path),
    `${mount}/undelete/${path}`,
  )
  await transport.requestVoid(`${cleanMount}/undelete/${cleanPath}`, {
    method: 'POST',
    body: { versions },
  })
}

export async function destroyKvVersions(
  transport: OpenBaoTransport,
  mount: string,
  path: string,
  versions: number[],
): Promise<void> {
  const cleanMount = transport.encodePathSegments(normalizeMountPath(mount), `${mount}/destroy`)
  const cleanPath = transport.encodePathSegments(normalizeSubPath(path), `${mount}/destroy/${path}`)
  await transport.requestVoid(`${cleanMount}/destroy/${cleanPath}`, {
    method: 'POST',
    body: { versions },
  })
}

export async function deleteKvMetadata(
  transport: OpenBaoTransport,
  mount: string,
  path: string,
): Promise<void> {
  const cleanMount = transport.encodePathSegments(normalizeMountPath(mount), `${mount}/metadata`)
  const cleanPath = transport.encodePathSegments(
    normalizeSubPath(path),
    `${mount}/metadata/${path}`,
  )
  await transport.requestVoid(`${cleanMount}/metadata/${cleanPath}`, {
    method: 'DELETE',
  })
}

// ---------------------------------------------------------------------------
// Response wrapping (sys/wrapping)
// ---------------------------------------------------------------------------

export async function wrapSecret(
  transport: OpenBaoTransport,
  params: {
    data: Record<string, string>
    ttl: string
  },
): Promise<{ token: string; ttl: number; creationTime: string }> {
  const res = await transport.fetch('sys/wrapping/wrap', {
    method: 'POST',
    body: { data: params.data },
    headers: { 'X-Vault-Wrap-TTL': params.ttl },
  })
  const json: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    const parsedErr = baoErrorPayloadSchema.safeParse(json)
    throw new OpenBaoError(
      res.status,
      parsedErr.success ? parsedErr.data.errors : [],
      'sys/wrapping/wrap',
    )
  }
  const wrapInfoSchema = z.object({
    wrap_info: z
      .object({
        token: z.string(),
        ttl: z.number().optional(),
        creation_time: z.string().optional(),
      })
      .nullable()
      .optional(),
  })
  const parsed = wrapInfoSchema.parse(json)
  const token = parsed.wrap_info?.token
  if (!token) {
    throw new OpenBaoError(500, ['Empty wrapping token response'], 'sys/wrapping/wrap')
  }
  return {
    token,
    ttl: parsed.wrap_info?.ttl ?? 0,
    creationTime: parsed.wrap_info?.creation_time ?? '',
  }
}

export async function lookupWrappedToken(
  transport: OpenBaoTransport,
  wrappingToken: string,
): Promise<{
  creationTime: string
  creationTtl: number
  creationPath: string
}> {
  const lookupTransport = transport.withToken(wrappingToken)
  const lookupSchema = z.object({
    creation_time: z.string().optional().default(''),
    creation_ttl: z.number().optional().default(0),
    creation_path: z.string().optional().default(''),
  })
  const res = await lookupTransport.requestEnvelope('sys/wrapping/lookup', lookupSchema, {
    method: 'POST',
    body: {},
  })
  return {
    creationTime: res.data?.creation_time ?? '',
    creationTtl: res.data?.creation_ttl ?? 0,
    creationPath: res.data?.creation_path ?? '',
  }
}

export async function unwrapSecret(
  transport: OpenBaoTransport,
  wrappingToken: string,
): Promise<Record<string, string>> {
  const unwrapTransport = transport.withToken(wrappingToken)
  const res = await unwrapTransport.requestEnvelope('sys/wrapping/unwrap', z.unknown(), {
    method: 'POST',
    body: {},
  })
  const rawData = res.data
  if (!rawData || typeof rawData !== 'object') return {}
  const nested = (rawData as Record<string, unknown>).data
  const data = nested && typeof nested === 'object' ? nested : (rawData as Record<string, unknown>)
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(data)) {
    if (value === null || value === undefined) continue
    result[key] = typeof value === 'string' ? value : JSON.stringify(value)
  }
  return result
}
