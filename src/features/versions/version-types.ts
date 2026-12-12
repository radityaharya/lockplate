import { createElement } from 'react'
import { Badge } from '@/components/ui/badge'
import type { KvVersionEntry } from '@/lib/openbao/schemas'

export interface ParsedVersionRow {
  version: number
  createdTime: string | null
  deletionTime: string | null
  destroyed: boolean
  isDeleted: boolean
  isActive: boolean
}

export type DiffStatus = 'added' | 'removed' | 'changed' | 'unchanged'
export type DiffFilter = 'all' | DiffStatus

export interface VersionDiffRow {
  key: string
  status: DiffStatus
  valueA?: string
  valueB?: string
}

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

export function formatExactTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Unknown timestamp'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${date.toLocaleString()} (${date.toISOString()})`
}

export function maskValue(value: string): string {
  if (value.length === 0) return '(empty)'
  return '•'.repeat(Math.min(Math.max(value.length, 6), 24))
}

export function parseVersions(raw: Record<string, KvVersionEntry> | undefined): ParsedVersionRow[] {
  if (!raw) return []
  return Object.entries(raw)
    .map(([verStr, entry]) => {
      const version = Number.parseInt(verStr, 10)
      const deletionTime =
        entry.deletion_time && entry.deletion_time.trim() !== '' ? entry.deletion_time : null
      const destroyed = Boolean(entry.destroyed)
      const isDeleted = !destroyed && Boolean(deletionTime)
      return {
        version,
        createdTime: entry.created_time ?? null,
        deletionTime,
        destroyed,
        isDeleted,
        isActive: !destroyed && !isDeleted,
      }
    })
    .filter((row) => Number.isFinite(row.version))
    .sort((a, b) => b.version - a.version)
}

export function buildVersionDiff(
  dataA: Record<string, string>,
  dataB: Record<string, string>,
): VersionDiffRow[] {
  const keys = new Set([...Object.keys(dataA), ...Object.keys(dataB)])
  const rows: VersionDiffRow[] = []
  for (const key of [...keys].sort((a, b) => a.localeCompare(b))) {
    const hasA = key in dataA
    const hasB = key in dataB
    const valA = dataA[key]
    const valB = dataB[key]
    if (!hasA && hasB) {
      rows.push({ key, status: 'added', valueB: valB })
    } else if (hasA && !hasB) {
      rows.push({ key, status: 'removed', valueA: valA })
    } else if (valA !== valB) {
      rows.push({ key, status: 'changed', valueA: valA, valueB: valB })
    } else {
      rows.push({ key, status: 'unchanged', valueA: valA, valueB: valB })
    }
  }
  return rows
}

export function countDiffs(rows: VersionDiffRow[]): Record<DiffFilter, number> {
  const counts: Record<DiffFilter, number> = {
    all: rows.length,
    added: 0,
    removed: 0,
    changed: 0,
    unchanged: 0,
  }
  for (const row of rows) {
    counts[row.status]++
  }
  return counts
}

export function filterDiffRows(
  rows: VersionDiffRow[],
  filter: DiffFilter,
  search: string,
  revealed: boolean,
): VersionDiffRow[] {
  const needle = search.trim().toLowerCase()
  return rows.filter((row) => {
    if (filter !== 'all' && row.status !== filter) return false
    if (!needle) return true
    if (row.key.toLowerCase().includes(needle)) return true
    if (revealed) {
      if (row.valueA?.toLowerCase().includes(needle)) return true
      if (row.valueB?.toLowerCase().includes(needle)) return true
    }
    return false
  })
}

export function DiffStatusBadge({ status }: { status: DiffStatus }) {
  switch (status) {
    case 'added':
      return createElement(Badge, { variant: 'success', className: 'text-2xs' }, '+ Added')
    case 'removed':
      return createElement(Badge, { variant: 'danger', className: 'text-2xs' }, '− Removed')
    case 'changed':
      return createElement(Badge, { variant: 'warning', className: 'text-2xs' }, '~ Changed')
    case 'unchanged':
      return createElement(Badge, { variant: 'outline', className: 'text-2xs' }, '= Same')
  }
}
