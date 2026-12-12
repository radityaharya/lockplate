import { z } from 'zod'

export const OPENBAO_MAX_METADATA_KEYS = 64
export const OPENBAO_MAX_METADATA_VALUE_BYTES = 512

export const secretValueTypeSchema = z.enum(['string', 'boolean', 'json', 'url', 'multiline'])
export type SecretValueType = z.infer<typeof secretValueTypeSchema>

export const compactKeyMetaSchema = z.object({
  d: z.string().max(320).optional(),
  t: z.array(z.string().max(32)).max(12).optional(),
  v: secretValueTypeSchema.optional(),
})

export interface KeyUiMetadata {
  description: string
  tags: string[]
  valueType?: SecretValueType
}

export interface AppUiMetadata {
  owner: string
  description: string
  tags: string[]
  /** Shared bundle names (under `shared/<bundle>/`) virtually linked by this application. */
  shared?: string[]
}

export interface ParsedCustomMetadata {
  app: AppUiMetadata
  keys: Record<string, KeyUiMetadata>
  unmanaged: Record<string, string>
  totalKeys: number
  maxKeys: number
  oversizedKeys: string[]
}

const KEY_PREFIX = 'ui.m.'

export function inferSecretValueType(value: string): SecretValueType {
  const trimmed = value.trim()
  if (trimmed === 'true' || trimmed === 'false') {
    return 'boolean'
  }
  if (value.includes('\n')) {
    return 'multiline'
  }
  if (/^https?:\/\/\S+/i.test(trimmed)) {
    return 'url'
  }
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      JSON.parse(trimmed)
      return 'json'
    } catch {
      // plain string fallback
    }
  }
  return 'string'
}

export function parseCustomMetadata(
  raw: Record<string, string> | null | undefined,
): ParsedCustomMetadata {
  const input = raw ?? {}
  const app: AppUiMetadata = {
    owner: input['ui.owner'] ?? '',
    description: input['ui.desc'] ?? '',
    tags: (input['ui.tags'] ?? '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
    shared: (input['ui.shared'] ?? '')
      .split(',')
      .map((s) => s.trim().replace(/^\/+|\/+$/g, ''))
      .filter(Boolean),
  }

  const keys: Record<string, KeyUiMetadata> = {}
  const unmanaged: Record<string, string> = {}
  const oversizedKeys: string[] = []
  const encoder = new TextEncoder()

  for (const [k, v] of Object.entries(input)) {
    if (encoder.encode(v).byteLength > OPENBAO_MAX_METADATA_VALUE_BYTES) {
      oversizedKeys.push(k)
    }

    if (k === 'ui.owner' || k === 'ui.desc' || k === 'ui.tags' || k === 'ui.shared') {
      continue
    }

    if (k.startsWith(KEY_PREFIX)) {
      const secretKey = k.slice(KEY_PREFIX.length)
      try {
        const parsed = compactKeyMetaSchema.safeParse(JSON.parse(v))
        if (parsed.success) {
          keys[secretKey] = {
            description: parsed.data.d ?? '',
            tags: parsed.data.t ?? [],
            valueType: parsed.data.v,
          }
          continue
        }
      } catch {
        // treat malformed as unmanaged
      }
    }

    unmanaged[k] = v
  }

  return {
    app,
    keys,
    unmanaged,
    totalKeys: Object.keys(input).length,
    maxKeys: OPENBAO_MAX_METADATA_KEYS,
    oversizedKeys,
  }
}

export interface SerializeMetadataResult {
  customMetadata: Record<string, string>
  totalKeys: number
  maxKeys: number
  exceedsKeyLimit: boolean
  oversizedKeys: string[]
}

export function serializeCustomMetadata(params: {
  app: AppUiMetadata
  keys: Record<string, KeyUiMetadata>
  unmanaged?: Record<string, string>
}): SerializeMetadataResult {
  const customMetadata: Record<string, string> = {
    ...(params.unmanaged ?? {}),
  }

  if (params.app.owner.trim()) {
    customMetadata['ui.owner'] = params.app.owner.trim()
  } else {
    delete customMetadata['ui.owner']
  }

  if (params.app.description.trim()) {
    customMetadata['ui.desc'] = params.app.description.trim()
  } else {
    delete customMetadata['ui.desc']
  }

  const cleanAppTags = params.app.tags.map((t) => t.trim()).filter(Boolean)
  if (cleanAppTags.length > 0) {
    customMetadata['ui.tags'] = cleanAppTags.join(',')
  } else {
    delete customMetadata['ui.tags']
  }

  const cleanShared = [
    ...new Set(
      (params.app.shared ?? []).map((s) => s.trim().replace(/^\/+|\/+$/g, '')).filter(Boolean),
    ),
  ]
  if (cleanShared.length > 0) {
    customMetadata['ui.shared'] = cleanShared.join(',')
  } else {
    delete customMetadata['ui.shared']
  }

  for (const [secretKey, meta] of Object.entries(params.keys)) {
    const compact: z.infer<typeof compactKeyMetaSchema> = {}
    if (meta.description.trim()) compact.d = meta.description.trim()
    if (meta.tags.length > 0) compact.t = meta.tags.map((t) => t.trim()).filter(Boolean)
    if (meta.valueType && meta.valueType !== 'string') compact.v = meta.valueType

    if (Object.keys(compact).length > 0) {
      customMetadata[`${KEY_PREFIX}${secretKey}`] = JSON.stringify(compact)
    } else {
      delete customMetadata[`${KEY_PREFIX}${secretKey}`]
    }
  }

  const encoder = new TextEncoder()
  const oversizedKeys: string[] = []
  for (const [k, v] of Object.entries(customMetadata)) {
    if (encoder.encode(v).byteLength > OPENBAO_MAX_METADATA_VALUE_BYTES) {
      oversizedKeys.push(k)
    }
  }

  const totalKeys = Object.keys(customMetadata).length
  return {
    customMetadata,
    totalKeys,
    maxKeys: OPENBAO_MAX_METADATA_KEYS,
    exceedsKeyLimit: totalKeys > OPENBAO_MAX_METADATA_KEYS,
    oversizedKeys,
  }
}
