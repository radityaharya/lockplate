import { z } from 'zod'
import { normalizeSubPath } from '@/lib/utils'

export interface EditableKvRow {
  id: string
  key: string
  value: string
}

export interface SecretEditorDraft {
  syncKey: string
  baseVersion: number
  rows: EditableKvRow[]
  dirty: boolean
}

export interface KvVersionRow {
  version: number
  createdTime: string | null
  deleted: boolean
  destroyed: boolean
}

export const MASK = '•'.repeat(12)

export const newSecretSchema = z.object({
  path: z
    .string()
    .trim()
    .min(1, 'Secret path is required')
    .refine((val) => !val.endsWith('/'), 'Path cannot end with a trailing slash'),
})

export function normalizeKvData(
  data: Record<string, unknown> | null | undefined,
): Record<string, string> {
  if (!data) return {}
  const result: Record<string, string> = {}
  for (const [k, v] of Object.entries(data)) {
    if (v === null || v === undefined) continue
    result[k] = typeof v === 'string' ? v : JSON.stringify(v)
  }
  return result
}

export function recordToRows(data: Record<string, string>): EditableKvRow[] {
  return Object.entries(data)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value], index) => ({
      id: `row-${index}-${key}`,
      key,
      value,
    }))
}

export function rowsToRecord(rows: EditableKvRow[]): {
  record: Record<string, string>
  error: string | null
} {
  const record: Record<string, string> = {}
  const seen = new Set<string>()
  for (const row of rows) {
    const trimmedKey = row.key.trim()
    if (!trimmedKey) {
      return { record: {}, error: 'All rows must have a key name.' }
    }
    if (seen.has(trimmedKey)) {
      return { record: {}, error: `Duplicate key "${trimmedKey}".` }
    }
    seen.add(trimmedKey)
    record[trimmedKey] = row.value
  }
  return { record, error: null }
}

export function joinKvPath(base: string, segment: string): string {
  const cleanBase = normalizeSubPath(base)
  const cleanSeg = normalizeSubPath(segment)
  if (!cleanBase) return cleanSeg
  if (!cleanSeg) return cleanBase
  return `${cleanBase}/${cleanSeg}`
}

export function parentKvPath(fullPath: string): string {
  const clean = normalizeSubPath(fullPath)
  if (!clean.includes('/')) return ''
  const parts = clean.split('/')
  parts.pop()
  return parts.join('/')
}

let rowCounter = 0
export function nextRowId(): string {
  rowCounter += 1
  return `kv-row-${rowCounter}`
}

interface KvVersionEntryLike {
  created_time?: string | null
  deletion_time?: string | null
  destroyed?: boolean
}

export function parseKvVersions(
  raw: Record<string, KvVersionEntryLike> | undefined,
): KvVersionRow[] {
  if (!raw) return []
  const rows: KvVersionRow[] = []
  for (const [verKey, info] of Object.entries(raw)) {
    const version = Number(verKey)
    if (!Number.isFinite(version)) continue
    const destroyed = Boolean(info.destroyed)
    rows.push({
      version,
      createdTime: info.created_time ?? null,
      deleted: Boolean(info.deletion_time) && !destroyed,
      destroyed,
    })
  }
  return rows.sort((a, b) => b.version - a.version)
}
