import {
  inferSecretValueType,
  parseCustomMetadata,
  type AppUiMetadata,
  type KeyUiMetadata,
  type SecretValueType,
} from '@/lib/openbao/metadata'
import type { KvMetadata } from '@/lib/openbao/schemas'
import { normalizeMountPath, normalizeSubPath } from '@/lib/utils'

/**
 * Staged edits per environment:
 * - `string`: new or updated value
 * - `null`: staged deletion of the key in that environment
 */
export type StagedChanges = Record<string, Record<string, string | null>>

export interface EnvCapabilities {
  canRead: boolean
  canWrite: boolean
  canWriteMeta: boolean
  canDelete: boolean
}

export interface SecretCellState {
  env: string
  value: string | undefined
  stagedValue: string | null | undefined
  effectiveValue: string | undefined
  isDirty: boolean
  isDeleted: boolean
  exists: boolean
  version: number
  /** Bundle name (e.g. `dwh`) when this cell's effective value is virtually inherited from `shared/<bundle>/<env>`. */
  inheritedFrom?: string
  /** Underlying value from a linked shared bundle in this environment, if any. */
  sharedValue?: string
  /** True when a local app value is overriding a linked shared bundle value in this environment. */
  isOverridden?: boolean
}

export type MatrixDiffStatus = 'synced' | 'differs' | 'missing'

export interface SecretMatrixRow {
  key: string
  cells: Record<string, SecretCellState>
  diffStatus: MatrixDiffStatus
  description: string
  tags: string[]
  valueType: SecretValueType
  /** Primary linked shared bundle that defines this key, if any. */
  sharedBundle?: string
  /** True when this key has no local app values in any environment and is purely inherited. */
  isInheritedOnly?: boolean
}

export interface StagedChangesSummary {
  totalEdits: number
  envCount: number
  touchesProduction: boolean
}

export function isProductionEnv(env: string): boolean {
  const lower = env.trim().toLowerCase()
  return lower === 'production' || lower === 'prod'
}

export function buildEnvSubPath(app: string, env: string): string {
  const cleanApp = normalizeSubPath(app)
  const cleanEnv = normalizeSubPath(env)
  return cleanApp ? `${cleanApp}/${cleanEnv}` : cleanEnv
}

export function buildEnvCapabilityPaths(
  mount: string,
  app: string,
  env: string,
): { dataPath: string; metadataPath: string } {
  const cleanMount = normalizeMountPath(mount)
  const subPath = buildEnvSubPath(app, env)
  return {
    dataPath: `${cleanMount}/data/${subPath}`,
    metadataPath: `${cleanMount}/metadata/${subPath}`,
  }
}

function hasAnyCapability(
  caps: readonly string[] | undefined,
  allowed: readonly string[],
): boolean {
  if (!caps || caps.length === 0) return false
  if (caps.includes('deny')) return false
  if (caps.includes('root')) return true
  return allowed.some((cap) => caps.includes(cap))
}

export function parseEnvCapabilities(
  capsMap: Record<string, string[]> | undefined,
  mount: string,
  app: string,
  env: string,
): EnvCapabilities {
  const { dataPath, metadataPath } = buildEnvCapabilityPaths(mount, app, env)
  const dataCaps = capsMap?.[dataPath]
  const metaCaps = capsMap?.[metadataPath]

  return {
    canRead: hasAnyCapability(dataCaps, ['read']),
    canWrite: hasAnyCapability(dataCaps, ['create', 'update', 'patch']),
    canWriteMeta: hasAnyCapability(metaCaps, ['create', 'update', 'patch']),
    canDelete: hasAnyCapability(dataCaps, ['delete']) || hasAnyCapability(metaCaps, ['delete']),
  }
}

export function normalizeSecretData(
  raw: Record<string, unknown> | null | undefined,
): Record<string, string> {
  const result: Record<string, string> = {}
  if (!raw) return result

  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined || value === null) continue
    if (typeof value === 'string') {
      result[key] = value
    } else if (typeof value === 'object') {
      try {
        result[key] = JSON.stringify(value)
      } catch {
        result[key] = String(value)
      }
    } else {
      result[key] = String(value)
    }
  }

  return result
}

export function extractAppMetadata(
  environments: readonly string[],
  metadataByEnv: Record<string, KvMetadata | null | undefined>,
): AppUiMetadata {
  let owner = ''
  let description = ''
  const tagSet = new Set<string>()
  const sharedSet = new Set<string>()

  for (const env of environments) {
    const parsed = parseCustomMetadata(metadataByEnv[env]?.custom_metadata)
    if (!owner && parsed.app.owner) owner = parsed.app.owner
    if (!description && parsed.app.description) description = parsed.app.description
    for (const tag of parsed.app.tags) {
      tagSet.add(tag)
    }
    for (const bundle of parsed.app.shared ?? []) {
      sharedSet.add(bundle)
    }
  }

  return {
    owner,
    description,
    tags: [...tagSet],
    shared: [...sharedSet],
  }
}

export interface SharedCellEntry {
  bundle: string
  value: string
  description?: string
}

export interface BuildMatrixRowsParams {
  environments: readonly string[]
  secretsByEnv: Record<string, Record<string, string>>
  versionsByEnv: Record<string, number>
  metadataByEnv?: Record<string, KvMetadata | null | undefined>
  staged: StagedChanges
  /** Optional virtually inherited shared secrets keyed by `env -> key -> { bundle, value }`. */
  sharedByEnv?: Record<string, Record<string, SharedCellEntry>>
}

export function buildMatrixRows(params: BuildMatrixRowsParams): SecretMatrixRow[] {
  const {
    environments,
    secretsByEnv,
    versionsByEnv,
    metadataByEnv = {},
    staged,
    sharedByEnv = {},
  } = params

  const allKeys = new Set<string>()
  const keyMetaMap: Record<string, KeyUiMetadata> = {}
  const sharedKeyMeta = new Map<string, { bundle: string; description?: string }>()

  for (const env of environments) {
    const secrets = secretsByEnv[env]
    if (secrets) {
      for (const key of Object.keys(secrets)) {
        allKeys.add(key)
      }
    }

    const envStaged = staged[env]
    if (envStaged) {
      for (const key of Object.keys(envStaged)) {
        allKeys.add(key)
      }
    }

    const envShared = sharedByEnv[env]
    if (envShared) {
      for (const [key, entry] of Object.entries(envShared)) {
        allKeys.add(key)
        if (!sharedKeyMeta.has(key)) {
          sharedKeyMeta.set(key, { bundle: entry.bundle, description: entry.description })
        }
      }
    }

    const parsedMeta = parseCustomMetadata(metadataByEnv[env]?.custom_metadata)
    for (const [secretKey, meta] of Object.entries(parsedMeta.keys)) {
      const existing = keyMetaMap[secretKey]
      if (!existing) {
        keyMetaMap[secretKey] = {
          description: meta.description,
          tags: [...meta.tags],
          valueType: meta.valueType,
        }
      } else {
        if (!existing.description && meta.description) {
          existing.description = meta.description
        }
        if (!existing.valueType && meta.valueType) {
          existing.valueType = meta.valueType
        }
        if (meta.tags.length > 0) {
          const mergedTags = new Set([...existing.tags, ...meta.tags])
          existing.tags = [...mergedTags]
        }
      }
    }
  }

  const sortedKeys = [...allKeys].sort((a, b) => a.localeCompare(b))
  const rows: SecretMatrixRow[] = []

  for (const key of sortedKeys) {
    const cells: Record<string, SecretCellState> = {}
    let presentCount = 0
    const distinctValues = new Set<string>()
    let sampleValue: string | undefined
    let hasAnyLocal = false
    const rowSharedInfo = sharedKeyMeta.get(key)

    for (const env of environments) {
      const rawValue = secretsByEnv[env]?.[key]
      const sharedEntry = sharedByEnv[env]?.[key]
      const envStaged = staged[env]
      const hasStaged =
        envStaged !== undefined && Object.prototype.hasOwnProperty.call(envStaged, key)
      const stagedValue = hasStaged ? envStaged[key] : undefined

      if (rawValue !== undefined || (stagedValue !== undefined && stagedValue !== null)) {
        hasAnyLocal = true
      }

      const isDeleted = stagedValue === null
      const effectiveValue = isDeleted
        ? sharedEntry?.value
        : stagedValue !== undefined
          ? stagedValue
          : rawValue !== undefined
            ? rawValue
            : sharedEntry?.value
      const isDirty = isDeleted
        ? rawValue !== undefined
        : stagedValue !== undefined && stagedValue !== rawValue
      const exists = effectiveValue !== undefined
      const inheritedFrom =
        !isDirty && rawValue === undefined && sharedEntry !== undefined
          ? sharedEntry.bundle
          : isDeleted && sharedEntry !== undefined
            ? sharedEntry.bundle
            : undefined
      const isOverridden =
        sharedEntry !== undefined &&
        ((!isDeleted && rawValue !== undefined) ||
          (stagedValue !== undefined && stagedValue !== null))

      if (exists) {
        presentCount += 1
        distinctValues.add(effectiveValue)
        if (sampleValue === undefined && effectiveValue !== '') {
          sampleValue = effectiveValue
        }
      } else if (sampleValue === undefined && rawValue !== undefined && rawValue !== '') {
        sampleValue = rawValue
      }

      cells[env] = {
        env,
        value: rawValue,
        stagedValue,
        effectiveValue,
        isDirty,
        isDeleted: isDeleted && sharedEntry === undefined,
        exists,
        version: versionsByEnv[env] ?? 0,
        inheritedFrom,
        sharedValue: sharedEntry?.value,
        isOverridden,
      }
    }

    let diffStatus: MatrixDiffStatus = 'synced'
    if (environments.length > 0) {
      if (presentCount < environments.length) {
        diffStatus = 'missing'
      } else if (distinctValues.size > 1) {
        diffStatus = 'differs'
      } else {
        diffStatus = 'synced'
      }
    }

    const meta = keyMetaMap[key]
    const valueType: SecretValueType =
      meta?.valueType ?? (sampleValue !== undefined ? inferSecretValueType(sampleValue) : 'string')

    rows.push({
      key,
      cells,
      diffStatus,
      description: meta?.description || rowSharedInfo?.description || '',
      tags: meta?.tags ?? [],
      valueType,
      sharedBundle: rowSharedInfo?.bundle,
      isInheritedOnly: Boolean(rowSharedInfo) && !hasAnyLocal,
    })
  }

  return rows
}

export function buildEnvWritePayload(
  baseSecrets: Record<string, string>,
  envStaged: Record<string, string | null> | undefined,
): Record<string, string> {
  const payload: Record<string, string> = { ...baseSecrets }
  if (!envStaged) return payload

  for (const [key, value] of Object.entries(envStaged)) {
    if (value === null) {
      delete payload[key]
    } else {
      payload[key] = value
    }
  }

  return payload
}

export function countStagedChanges(staged: StagedChanges): StagedChangesSummary {
  let totalEdits = 0
  let envCount = 0
  let touchesProduction = false

  for (const [env, changes] of Object.entries(staged)) {
    const count = Object.keys(changes).length
    if (count > 0) {
      totalEdits += count
      envCount += 1
      if (isProductionEnv(env)) {
        touchesProduction = true
      }
    }
  }

  return { totalEdits, envCount, touchesProduction }
}

export function setStagedCellValue(
  current: StagedChanges,
  env: string,
  key: string,
  nextValue: string | null,
  originalValue: string | undefined,
): StagedChanges {
  const envMap = { ...(current[env] ?? {}) }

  const isNoOp =
    (nextValue === null && originalValue === undefined) ||
    (nextValue !== null && nextValue === originalValue)

  if (isNoOp) {
    delete envMap[key]
  } else {
    envMap[key] = nextValue
  }

  const next: StagedChanges = { ...current }
  if (Object.keys(envMap).length === 0) {
    delete next[env]
  } else {
    next[env] = envMap
  }
  return next
}

export function mergeStagedChanges(
  current: StagedChanges,
  incoming: StagedChanges,
  secretsByEnv: Record<string, Record<string, string>>,
): StagedChanges {
  let next = current
  for (const [env, keyMap] of Object.entries(incoming)) {
    for (const [key, value] of Object.entries(keyMap)) {
      next = setStagedCellValue(next, env, key, value, secretsByEnv[env]?.[key])
    }
  }
  return next
}
