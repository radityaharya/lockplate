import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { EnvLabel } from '@/components/layout/page'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import { cn, envToneClass, normalizeMountPath, normalizeSubPath } from '@/lib/utils'
import { VersionDiffView } from './version-diff-view'
import { VersionTimeline } from './version-timeline'
import { normalizeKvData, parseVersions, type ParsedVersionRow } from './version-types'

export interface VersionsDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mount: string
  path: string
  envLabel?: string
  initialVersionA?: number
  initialVersionB?: number
}

export interface VersionHistoryPanelProps {
  mount: string
  path: string
  envLabel?: string
  initialVersionA?: number
  initialVersionB?: number
}

export function VersionHistoryPanel({
  mount,
  path,
  envLabel,
  initialVersionA,
  initialVersionB,
}: VersionHistoryPanelProps) {
  const cleanMount = normalizeMountPath(mount)
  const cleanPath = normalizeSubPath(path)
  return (
    <TooltipProvider>
      <VersionsDrawerBody
        key={`${cleanMount}:${cleanPath}:${initialVersionA ?? ''}:${initialVersionB ?? ''}`}
        cleanMount={cleanMount}
        cleanPath={cleanPath}
        envLabel={envLabel}
        initialVersionA={initialVersionA}
        initialVersionB={initialVersionB}
      />
    </TooltipProvider>
  )
}

/** Kept for the KV browser, which has no page tab for history. */
export function VersionsDrawer({
  open,
  onOpenChange,
  mount,
  path,
  envLabel,
  initialVersionA,
  initialVersionB,
}: VersionsDrawerProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Version history</DialogTitle>
          <DialogDescription className="font-mono">
            {normalizeMountPath(mount)}/{normalizeSubPath(path)}
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <VersionHistoryPanel
            mount={mount}
            path={path}
            envLabel={envLabel}
            initialVersionA={initialVersionA}
            initialVersionB={initialVersionB}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

interface VersionsDrawerBodyProps {
  cleanMount: string
  cleanPath: string
  envLabel?: string
  initialVersionA?: number
  initialVersionB?: number
}

function VersionsDrawerBody({
  cleanMount,
  cleanPath,
  envLabel,
  initialVersionA,
  initialVersionB,
}: VersionsDrawerBodyProps) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()

  const [overrideA, setOverrideA] = useState<number | undefined>(initialVersionA)
  const [overrideB, setOverrideB] = useState<number | undefined>(initialVersionB)

  const isProdTarget = Boolean(
    envLabel &&
    (envLabel.trim().toLowerCase() === 'production' || envLabel.trim().toLowerCase() === 'prod'),
  )

  const metadataQuery = useQuery({
    ...baoQueries.kvMetadata(client, cleanMount, cleanPath),
    enabled: Boolean(cleanMount && cleanPath),
  })

  const versions = useMemo<ParsedVersionRow[]>(
    () => parseVersions(metadataQuery.data?.versions),
    [metadataQuery.data],
  )

  const versionMap = useMemo(() => {
    const map = new Map<number, ParsedVersionRow>()
    for (const row of versions) {
      map.set(row.version, row)
    }
    return map
  }, [versions])

  const currentVersion = metadataQuery.data?.current_version ?? versions[0]?.version ?? 0

  const activeVersions = useMemo(() => versions.filter((v) => v.isActive), [versions])
  const fallbackB = activeVersions[0]?.version ?? versions[0]?.version
  const fallbackA = activeVersions[1]?.version ?? activeVersions[0]?.version ?? versions[0]?.version

  const versionA =
    overrideA !== undefined && (versions.length === 0 || versionMap.has(overrideA))
      ? overrideA
      : fallbackA
  const versionB =
    overrideB !== undefined && (versions.length === 0 || versionMap.has(overrideB))
      ? overrideB
      : fallbackB

  const versionAMeta = versionA !== undefined ? versionMap.get(versionA) : undefined
  const versionBMeta = versionB !== undefined ? versionMap.get(versionB) : undefined

  const canReadVersionA = versionA !== undefined && (versionAMeta?.isActive ?? false)
  const canReadVersionB = versionB !== undefined && (versionBMeta?.isActive ?? false)

  const secretAQuery = useQuery({
    ...baoQueries.kvSecret(client, cleanMount, cleanPath, versionA),
    enabled: canReadVersionA,
  })

  const secretBQuery = useQuery({
    ...baoQueries.kvSecret(client, cleanMount, cleanPath, versionB),
    enabled: canReadVersionB,
  })

  const dataA = useMemo(
    () => (canReadVersionA ? normalizeKvData(secretAQuery.data?.data) : {}),
    [canReadVersionA, secretAQuery.data],
  )
  const dataB = useMemo(
    () => (canReadVersionB ? normalizeKvData(secretBQuery.data?.data) : {}),
    [canReadVersionB, secretBQuery.data],
  )

  const envTone = envLabel ? envToneClass(envLabel) : null
  const isDiffLoading =
    (canReadVersionA && secretAQuery.isLoading) || (canReadVersionB && secretBQuery.isLoading)

  async function invalidateSecretQueries() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvMetadata(cleanMount, cleanPath) }),
      queryClient.invalidateQueries({
        queryKey: [...baoQueryKeys.all, 'kv', 'secret', cleanMount, cleanPath],
      }),
    ])
  }

  function handleSwapVersions() {
    setOverrideA(versionB)
    setOverrideB(versionA)
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <p className="truncate font-mono text-xs text-fg-subtle">
            {cleanMount}/{cleanPath}
          </p>
          {envTone ? <EnvLabel env={envLabel ?? ''} /> : null}
        </div>
        <div className="flex items-center gap-2">
          {metadataQuery.data ? (
            <span className="font-mono text-2xs text-fg-muted tabular-nums">
              latest v{currentVersion}
              {metadataQuery.data.max_versions > 0
                ? ` · max ${metadataQuery.data.max_versions}`
                : ''}
              {metadataQuery.data.cas_required ? ' · CAS required' : ''}
            </span>
          ) : null}
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => void metadataQuery.refetch()}
            disabled={metadataQuery.isFetching}
            title="Refresh version metadata"
          >
            <RefreshCw className={cn('size-3.5', metadataQuery.isFetching && 'animate-spin')} />
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-5">
        <VersionTimeline
          cleanMount={cleanMount}
          cleanPath={cleanPath}
          envLabel={envLabel}
          isProdTarget={isProdTarget}
          versions={versions}
          currentVersion={currentVersion}
          versionA={versionA}
          versionB={versionB}
          onSelectA={setOverrideA}
          onSelectB={setOverrideB}
          onRolledBack={(fromVersion, newVersion) => {
            setOverrideA(currentVersion || fromVersion)
            setOverrideB(newVersion)
          }}
          isLoading={metadataQuery.isLoading}
          error={metadataQuery.isError ? metadataQuery.error : null}
          onInvalidated={invalidateSecretQueries}
        />

        <VersionDiffView
          versions={versions}
          versionA={versionA}
          versionB={versionB}
          onSelectA={setOverrideA}
          onSelectB={setOverrideB}
          onSwap={handleSwapVersions}
          dataA={dataA}
          dataB={dataB}
          isDiffLoading={isDiffLoading}
        />
      </div>
    </>
  )
}
