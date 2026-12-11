import type { KvMetadata } from '@/lib/openbao/schemas'
import { Badge } from '@/components/ui/badge'
export interface ActivityTimelineEntry {
  id: string
  env: string
  version: number
  createdTime: string | null
  deletionTime: string | null
  isDeleted: boolean
  isDestroyed: boolean
  isCurrent: boolean
  timestampMs: number
}

function parseIsoTimestamp(iso: string | null | undefined): number {
  if (!iso) return 0
  const trimmed = iso.trim()
  if (!trimmed) return 0
  const parsed = Date.parse(trimmed)
  return Number.isNaN(parsed) ? 0 : parsed
}

export function buildActivityTimeline(
  environments: readonly string[],
  metadataByEnv: Record<string, KvMetadata | null | undefined>,
): ActivityTimelineEntry[] {
  const entries: ActivityTimelineEntry[] = []

  for (const env of environments) {
    const meta = metadataByEnv[env]
    if (!meta?.versions) continue

    for (const [versionKey, versionInfo] of Object.entries(meta.versions)) {
      const version = Number.parseInt(versionKey, 10)
      if (Number.isNaN(version)) continue

      const createdTime =
        versionInfo.created_time && versionInfo.created_time.trim().length > 0
          ? versionInfo.created_time
          : null
      const deletionTime =
        versionInfo.deletion_time && versionInfo.deletion_time.trim().length > 0
          ? versionInfo.deletion_time
          : null

      const createdMs = parseIsoTimestamp(createdTime)
      const deletionMs = parseIsoTimestamp(deletionTime)
      const isDeleted = deletionMs > 0
      const isDestroyed = Boolean(versionInfo.destroyed)
      const isCurrent = version === meta.current_version && !isDeleted && !isDestroyed
      const timestampMs = Math.max(createdMs, deletionMs)

      entries.push({
        id: `${env}:v${version}`,
        env,
        version,
        createdTime,
        deletionTime: isDeleted ? deletionTime : null,
        isDeleted,
        isDestroyed,
        isCurrent,
        timestampMs,
      })
    }
  }

  entries.sort((a, b) => {
    if (b.timestampMs !== a.timestampMs) return b.timestampMs - a.timestampMs
    if (b.version !== a.version) return b.version - a.version
    return a.env.localeCompare(b.env)
  })

  return entries
}
import { Fragment, useMemo, useState } from 'react'
import { Activity as ActivityIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  EmptyState,
  EnvLabel,
  EnvSegmented,
  Table,
  TableShell,
  Td,
  Th,
  THead,
  Tr,
} from '@/components/layout/page'

function dayLabel(timestampMs: number): string {
  if (!timestampMs) return 'Unknown date'
  const d = new Date(timestampMs)
  const today = new Date()
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  if (sameDay(d, today)) return 'Today'
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (sameDay(d, yesterday)) return 'Yesterday'
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export interface ActivityPanelProps {
  environments: readonly string[]
  metadataByEnv: Record<string, KvMetadata | null | undefined>
  pending?: boolean
  onInspectVersion: (env: string, version?: number) => void
}

export function ActivityPanel({
  environments,
  metadataByEnv,
  pending,
  onInspectVersion,
}: ActivityPanelProps) {
  const timeline = useMemo(
    () => buildActivityTimeline(environments, metadataByEnv),
    [environments, metadataByEnv],
  )
  const [envFilter, setEnvFilter] = useState<string>('all')
  const envCounts = useMemo(() => {
    const counts: Record<string, number> = { __all: timeline.length }
    for (const entry of timeline) counts[entry.env] = (counts[entry.env] ?? 0) + 1
    return counts
  }, [timeline])

  // A filter for a handful of rows is chrome; only offer it at 8+ entries.
  const showEnvFilter = timeline.length >= 8
  const activeFilter = showEnvFilter ? envFilter : 'all'
  const filtered =
    activeFilter === 'all' ? timeline : timeline.filter((e) => e.env === activeFilter)

  if (pending) {
    return (
      <TableShell aria-busy="true">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className={
              'flex h-10 items-center gap-3 px-3' + (i > 0 ? ' border-t border-hairline' : '')
            }
          >
            <div className="h-3 w-40 animate-pulse rounded-sm bg-surface-hover" />
          </div>
        ))}
      </TableShell>
    )
  }

  if (filtered.length === 0) {
    return (
      <EmptyState
        icon={<ActivityIcon />}
        title="No version activity yet"
        description={
          timeline.length === 0 ? 'Writes will appear here.' : 'No activity in this environment.'
        }
      />
    )
  }

  const groups: Array<{ label: string; entries: ActivityTimelineEntry[] }> = []
  for (const entry of filtered) {
    const label = dayLabel(entry.timestampMs)
    const last = groups[groups.length - 1]
    if (last && last.label === label) last.entries.push(entry)
    else groups.push({ label, entries: [entry] })
  }

  return (
    <div className="space-y-4">
      {showEnvFilter ? (
        <EnvSegmented
          value={envFilter}
          onChange={setEnvFilter}
          options={[...environments]}
          counts={envCounts}
          allLabel="All environments"
        />
      ) : null}
      <TableShell>
        <Table>
          <THead>
            <tr>
              <Th className="hidden w-24 sm:table-cell">Time</Th>
              <Th className="w-40 sm:w-64">Environment</Th>
              <Th className="w-40 sm:w-48">Version</Th>
              <Th className="w-28 text-right">
                <span className="sr-only">Inspect</span>
              </Th>
            </tr>
          </THead>
          <tbody>
            {groups.map((group) => (
              <Fragment key={group.label}>
                <tr className="h-9 border-t border-hairline bg-surface-elevated">
                  <td colSpan={4} className="px-3 text-sm font-medium text-fg">
                    {group.label}
                  </td>
                </tr>
                {group.entries.map((entry) => {
                  const time = entry.createdTime
                    ? new Date(entry.createdTime).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                      })
                    : '—'
                  return (
                    <Tr
                      key={entry.id}
                      interactive={false}
                      title={
                        entry.createdTime ? new Date(entry.createdTime).toLocaleString() : undefined
                      }
                    >
                      <Td className="hidden font-mono text-xs text-fg-subtle tabular-nums sm:table-cell">
                        {time}
                      </Td>
                      <Td>
                        <EnvLabel env={entry.env} className="text-xs" />
                      </Td>
                      <Td className="font-mono text-sm text-fg">
                        <span className="inline-flex flex-wrap items-center gap-2 whitespace-nowrap">
                          <span>v{entry.version}</span>
                          {entry.isDestroyed ? (
                            <Badge variant="danger">destroyed</Badge>
                          ) : entry.isDeleted ? (
                            <Badge variant="warning">deleted</Badge>
                          ) : entry.isCurrent ? (
                            <Badge variant="secondary" className="bg-surface-elevated">
                              current
                            </Badge>
                          ) : null}
                        </span>
                      </Td>
                      <Td className="text-right">
                        <span className="opacity-100 transition-opacity group-focus-within/row:opacity-100 sm:opacity-0 sm:group-hover/row:opacity-100 sm:focus-within:opacity-100">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="pr-0"
                            onClick={() => onInspectVersion(entry.env, entry.version)}
                          >
                            View diff
                          </Button>
                        </span>
                      </Td>
                    </Tr>
                  )
                })}
              </Fragment>
            ))}
          </tbody>
        </Table>
      </TableShell>
      <p className="text-xs text-fg-subtle">Author isn't recorded by KV v2.</p>
    </div>
  )
}

export const ActivityDrawer = ActivityPanel
export type ActivityDrawerProps = ActivityPanelProps
