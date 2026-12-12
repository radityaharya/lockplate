import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useHotkey } from '@tanstack/react-hotkeys'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useBlocker, useNavigate } from '@tanstack/react-router'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDot,
  CircleHelp,
  Copy,
  Download,
  Eye,
  EyeOff,
  Folder,
  History,
  Layers,
  Link2,
  Lock,
  Maximize2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Share2,
  SlidersHorizontal,
  StickyNote,
  Terminal,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { Tabs } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import {
  EmptyState,
  EnvLabel,
  EnvSegmented,
  PageHeader,
  PageTabsList,
  PageTabsPanel,
  PageTabsTrigger,
  PageWide,
  RowActions,
  TableShell,
  envDotClass,
  envRuleClass,
} from '@/components/layout/page'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { EnvExportMenu } from '@/features/env-io/env-export-menu'
import { EnvImportDialog } from '@/features/env-io/env-import-dialog'
import { serializeSecrets, type ExportFormat } from '@/lib/env-parser'
import { OpenBaoError } from '@/lib/openbao/client'
import { parseCustomMetadata } from '@/lib/openbao/metadata'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import type { KvMetadata } from '@/lib/openbao/schemas'
import type { MatrixSearch, MatrixTab } from '@/lib/router-search'
import { cn, sortEnvironmentNames } from '@/lib/utils'
import { ComparePanel } from '@/features/diff-promote/promote-drawer'
import { VersionHistoryPanel } from '@/features/versions/history-panel'
import { ActivityPanel } from './activity-drawer'
import { AddEnvPopover } from './add-env-popover'
import { ConnectPopover } from './connect-popover'
import { InsightsPanel } from './health-scanner-drawer'
import {
  buildEnvCapabilityPaths,
  buildEnvSubPath,
  buildMatrixRows,
  countStagedChanges,
  extractAppMetadata,
  mergeStagedChanges,
  normalizeSecretData,
  parseEnvCapabilities,
  setStagedCellValue,
  type EnvCapabilities,
  type SecretCellState,
  type SecretMatrixRow,
  type SharedCellEntry,
  type StagedChanges,
} from './matrix-builder'
import { RowDetailPanel } from './row-detail-panel'
import { readEnvOrder } from './metadata-panel'
import { SecretGeneratorPopover, generateCryptoSecret } from './secret-generator-popover'
import { SettingsTab } from './settings-tab'
import { SharedConsumersStrip, SharedLinksPopover } from './shared-links-popover'
import { SharePopover } from './share-popover'
import { StagedChangesDock } from './staged-changes-dock'

export interface KvMatrixWorkspaceProps {
  mount: string
  app: string
  /** Optional display label when `app` includes a prefix such as `shared/<bundle>`. */
  displayName?: string
  /** `'app'` (default) supports linking shared bundles; `'shared'` shows consuming apps. */
  kind?: 'app' | 'shared'
  search: MatrixSearch
  onSearchChange: (updater: (prev: MatrixSearch) => MatrixSearch) => void
}

const MASK = '•'.repeat(12)
const TABS: Array<{ value: MatrixTab; label: string }> = [
  { value: 'secrets', label: 'Secrets' },
  { value: 'compare', label: 'Compare' },
  { value: 'history', label: 'History' },
  { value: 'activity', label: 'Activity' },
  { value: 'insights', label: 'Insights' },
  { value: 'settings', label: 'Settings' },
]

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

type DisplayItem =
  | {
      kind: 'folder'
      id: string
      name: string
      fullPath: string
      keyCount: number
      folderCount: number
    }
  | { kind: 'key'; id: string; row: SecretMatrixRow }

export function KvMatrixWorkspace({
  mount,
  app,
  displayName,
  kind = 'app',
  search,
  onSearchChange,
}: KvMatrixWorkspaceProps) {
  const isSharedWorkspace = kind === 'shared'
  const titleLabel = displayName ?? app
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const searchInputRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const tab: MatrixTab = search.tab ?? 'secrets'

  const [staged, setStaged] = useState<StagedChanges>({})
  const [reviewOpen, setReviewOpen] = useState(false)
  const [revealAll, setRevealAll] = useState(false)
  const [revealOnHover, setRevealOnHover] = useState(false)
  const [revealedCells, setRevealedCells] = useState<Record<string, boolean>>({})
  const [editingCell, setEditingCell] = useState<{ key: string; env: string } | null>(null)
  const [detailKey, setDetailKey] = useState<string | null>(null)
  const [detailFocusEnv, setDetailFocusEnv] = useState<string | undefined>(undefined)
  const [draftOpen, setDraftOpen] = useState(false)
  const [draftGenerated, setDraftGenerated] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [addEnvOpen, setAddEnvOpen] = useState(false)
  const [deleteAppOpen, setDeleteAppOpen] = useState(false)
  const [envToDelete, setEnvToDelete] = useState<string | null>(null)
  const [selectedKeys, setSelectedKeys] = useState<Record<string, boolean>>({})
  const [hiddenEnvs, setHiddenEnvs] = useState<Record<string, boolean>>({})
  const [stagedOnly, setStagedOnly] = useState(false)
  const [matchValues, setMatchValues] = useState(false)
  const [sortDesc, setSortDesc] = useState(false)
  const [histEnv, setHistEnv] = useState<string | undefined>(search.histEnv)

  const [searchDraft, setSearchDraft] = useState(search.q ?? '')
  const [debouncedQuery] = useDebouncedValue(searchDraft, { wait: 160 })
  useEffect(() => {
    const incoming = search.q ?? ''
    setSearchDraft((prev) => (prev === incoming ? prev : incoming))
  }, [search.q])
  useEffect(() => {
    const normalized = debouncedQuery.trim() || undefined
    if (normalized !== search.q) {
      onSearchChange((prev) => (prev.q === normalized ? prev : { ...prev, q: normalized }))
    }
  }, [debouncedQuery, search.q, onSearchChange])

  useEffect(() => {
    setStaged({})
    setReviewOpen(false)
    setRevealAll(false)
    setRevealedCells({})
    setEditingCell(null)
    setDetailKey(null)
    setDraftOpen(false)
    setHiddenEnvs({})
    setSelectedKeys({})
  }, [mount, app])

  useEffect(() => {
    if (search.histEnv) setHistEnv(search.histEnv)
  }, [search.histEnv])

  useEffect(() => {
    if (search.drawer === 'metadata' && search.key) setDetailKey(search.key)
  }, [search.drawer, search.key])

  // -------------------------------------------------------------- data
  const envListQuery = useQuery(baoQueries.kvList(client, mount, app))
  const environments = useMemo(() => {
    const raw = envListQuery.data ?? []
    const cleaned = raw.map((i) => i.replace(/\/+$/, '')).filter(Boolean)
    return sortEnvironmentNames([...new Set(cleaned)])
  }, [envListQuery.data])

  const secretCombine = useCallback(
    (results: Array<{ data?: unknown; isPending: boolean; isFetching: boolean }>) => ({
      pending: results.some((r) => r.isPending),
      fetching: results.some((r) => r.isFetching),
      data: results.map((r) => r.data),
    }),
    [],
  )
  const secretsCombined = useQueries({
    queries: environments.map((env) => ({
      ...baoQueries.kvSecret(client, mount, buildEnvSubPath(app, env)),
      retry: (count: number, error: Error) =>
        error instanceof OpenBaoError && (error.isNotFound || error.isPermissionDenied)
          ? false
          : count < 1,
    })),
    combine: secretCombine,
  })
  const metadataCombined = useQueries({
    queries: environments.map((env) =>
      baoQueries.kvMetadata(client, mount, buildEnvSubPath(app, env)),
    ),
    combine: secretCombine,
  })

  const capabilityPaths = useMemo(() => {
    const paths: string[] = []
    for (const env of environments) {
      const { dataPath, metadataPath } = buildEnvCapabilityPaths(mount, app, env)
      paths.push(dataPath, metadataPath)
    }
    return paths
  }, [environments, mount, app])
  const capabilitiesQuery = useQuery(baoQueries.capabilities(client, capabilityPaths))

  // Capability lookup must gate the lists too: secrets/metadata can resolve
  // first, and until sys/capabilities-self lands every cell falls back to
  // canRead=false ("No read access") even for a root token. Guarded by
  // capabilityPaths.length because a disabled query stays pending forever.
  const capabilitiesPending = capabilityPaths.length > 0 && capabilitiesQuery.isPending
  const isPending =
    envListQuery.isPending ||
    secretsCombined.pending ||
    metadataCombined.pending ||
    capabilitiesPending

  const { secretsByEnv, versionsByEnv, metadataByEnv, capabilitiesByEnv } = useMemo(() => {
    const secrets: Record<string, Record<string, string>> = {}
    const versions: Record<string, number> = {}
    const meta: Record<string, KvMetadata | null | undefined> = {}
    const caps: Record<string, EnvCapabilities> = {}
    environments.forEach((env, i) => {
      const s = secretsCombined.data[i] as
        { data?: Record<string, unknown>; metadata?: { version: number } } | undefined
      secrets[env] = normalizeSecretData(s?.data)
      meta[env] = metadataCombined.data[i] as KvMetadata | null | undefined
      versions[env] = s?.metadata?.version ?? meta[env]?.current_version ?? 0
      const parsedCaps = parseEnvCapabilities(capabilitiesQuery.data, mount, app, env)
      // If the capabilities call failed but the secret read succeeded, the
      // token demonstrably can read this env — don't claim otherwise.
      if (capabilitiesQuery.data === undefined && s !== undefined) parsedCaps.canRead = true
      caps[env] = parsedCaps
    })
    return {
      secretsByEnv: secrets,
      versionsByEnv: versions,
      metadataByEnv: meta,
      capabilitiesByEnv: caps,
    }
  }, [
    environments,
    secretsCombined.data,
    metadataCombined.data,
    capabilitiesQuery.data,
    mount,
    app,
  ])

  const orderedEnvs = useMemo(
    () => readEnvOrder(environments, metadataByEnv),
    [environments, metadataByEnv],
  )
  const visibleEnvs = orderedEnvs.filter((e) => !hiddenEnvs[e])

  const appMetadata = useMemo(
    () => extractAppMetadata(orderedEnvs, metadataByEnv),
    [orderedEnvs, metadataByEnv],
  )
  const linkedSharedBundles = useMemo(
    () => (isSharedWorkspace ? [] : (appMetadata.shared ?? [])),
    [isSharedWorkspace, appMetadata.shared],
  )

  const sharedFetchTargets = useMemo(() => {
    const out: Array<{ bundle: string; env: string; path: string }> = []
    for (const bundle of linkedSharedBundles) {
      for (const env of orderedEnvs) {
        out.push({ bundle, env, path: buildEnvSubPath(`shared/${bundle}`, env) })
      }
    }
    return out
  }, [linkedSharedBundles, orderedEnvs])

  const sharedSecretsCombined = useQueries({
    queries: sharedFetchTargets.map((t) => ({
      ...baoQueries.kvSecret(client, mount, t.path),
      retry: false,
    })),
    combine: secretCombine,
  })

  const sharedMetaCombined = useQueries({
    queries: sharedFetchTargets.map((t) => ({
      ...baoQueries.kvMetadata(client, mount, t.path),
      retry: false,
    })),
    combine: secretCombine,
  })

  const { sharedByEnv, sharedSecretsByBundle, mergedSharedFlatByEnv } = useMemo(() => {
    const byEnv: Record<string, Record<string, SharedCellEntry>> = {}
    const byBundle: Record<string, Record<string, Record<string, string>>> = {}
    const flatByEnv: Record<string, Record<string, string>> = {}

    sharedFetchTargets.forEach((t, idx) => {
      const s = sharedSecretsCombined.data[idx] as { data?: Record<string, unknown> } | undefined
      const m = sharedMetaCombined.data[idx] as KvMetadata | null | undefined
      const normalized = normalizeSecretData(s?.data)
      const parsedMeta = parseCustomMetadata(m?.custom_metadata)

      byBundle[t.bundle] ??= {}
      byBundle[t.bundle]![t.env] = normalized

      byEnv[t.env] ??= {}
      flatByEnv[t.env] ??= {}
      for (const [k, val] of Object.entries(normalized)) {
        byEnv[t.env]![k] = {
          bundle: t.bundle,
          value: val,
          description: parsedMeta.keys[k]?.description,
        }
        flatByEnv[t.env]![k] = val
      }
    })

    return {
      sharedByEnv: byEnv,
      sharedSecretsByBundle: byBundle,
      mergedSharedFlatByEnv: flatByEnv,
    }
  }, [sharedFetchTargets, sharedSecretsCombined.data, sharedMetaCombined.data])

  const allRows = useMemo(
    () =>
      buildMatrixRows({
        environments: orderedEnvs,
        secretsByEnv,
        versionsByEnv,
        metadataByEnv,
        staged,
        sharedByEnv,
      }),
    [orderedEnvs, secretsByEnv, versionsByEnv, metadataByEnv, staged, sharedByEnv],
  )
  const stagedSummary = useMemo(() => countStagedChanges(staged), [staged])

  // Guard against accidental route changes or tab closes while staged CAS edits are uncommitted.
  const navBlocker = useBlocker({
    shouldBlockFn: () => stagedSummary.totalEdits > 0,
    withResolver: true,
    enableBeforeUnload: () => stagedSummary.totalEdits > 0,
  })

  const keyDescriptions = useMemo(() => {
    const map: Record<string, string> = {}
    for (const r of allRows) {
      if (r.description.trim()) map[r.key] = r.description
    }
    return map
  }, [allRows])

  const primaryExportEnv =
    (search.env && orderedEnvs.includes(search.env) ? search.env : undefined) ??
    orderedEnvs.find((e) => capabilitiesByEnv[e]?.canRead) ??
    orderedEnvs[0] ??
    ''
  const allTags = useMemo(() => {
    const set = new Set<string>()
    for (const r of allRows) for (const t of r.tags) set.add(t)
    return [...set].sort()
  }, [allRows])

  // -------------------------------------------------------------- navigation helpers
  const setTab = useCallback(
    (next: MatrixTab, extra?: Partial<MatrixSearch>) => {
      onSearchChange((prev) => ({ ...prev, tab: next, histEnv: undefined, ...extra }))
    },
    [onSearchChange],
  )
  const scope = search.path ?? ''
  const goHistory = useCallback(
    (env: string, version?: number) => {
      setHistEnv(env)
      setTab('history', {
        histEnv: env,
        ...(version ? { vA: version > 1 ? version - 1 : version, vB: version } : {}),
      })
    },
    [setTab],
  )

  // -------------------------------------------------------------- staging
  const stageCell = useCallback(
    (env: string, key: string, value: string | null) => {
      setStaged((prev) => setStagedCellValue(prev, env, key, value, secretsByEnv[env]?.[key]))
    },
    [secretsByEnv],
  )
  const revertCell = useCallback((env: string, key: string) => {
    setStaged((prev) => {
      const envMap = prev[env]
      if (!envMap || !(key in envMap)) return prev
      const nextMap = { ...envMap }
      delete nextMap[key]
      const next: StagedChanges = { ...prev }
      if (Object.keys(nextMap).length === 0) delete next[env]
      else next[env] = nextMap
      return next
    })
  }, [])
  const discardEnv = useCallback((env: string) => {
    setStaged((prev) => {
      if (!(env in prev)) return prev
      const next = { ...prev }
      delete next[env]
      return next
    })
  }, [])
  const invalidateEnv = useCallback(
    async (env: string) => {
      const subPath = buildEnvSubPath(app, env)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvSecret(mount, subPath) }),
        queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvMetadata(mount, subPath) }),
      ])
    },
    [queryClient, mount, app],
  )
  const onEnvCommitted = useCallback(
    async (env: string) => {
      discardEnv(env)
      await invalidateEnv(env)
    },
    [discardEnv, invalidateEnv],
  )
  const reloadLatest = useCallback(
    async (env: string) => {
      const subPath = buildEnvSubPath(app, env)
      try {
        const fresh = await queryClient.fetchQuery({
          ...baoQueries.kvSecret(client, mount, subPath),
          staleTime: 0,
        })
        await queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvMetadata(mount, subPath) })
        return { secrets: normalizeSecretData(fresh.data), version: fresh.metadata.version }
      } catch {
        return null
      }
    },
    [client, queryClient, mount, app],
  )
  const refreshAll = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(mount, app) })
    await Promise.all(orderedEnvs.map(invalidateEnv))
    toast.success('Refreshed from OpenBao')
  }, [queryClient, mount, app, orderedEnvs, invalidateEnv])

  const exportEnv = useCallback(
    async (
      env: string,
      format: ExportFormat,
      mode: 'copy' | 'download',
      keysFilter?: Set<string>,
    ) => {
      const effective: Record<string, string> = {}
      for (const row of allRows) {
        if (keysFilter && !keysFilter.has(row.key)) continue
        const cell = row.cells[env]
        if (cell?.exists && cell.effectiveValue !== undefined)
          effective[row.key] = cell.effectiveValue
      }
      const serialized = serializeSecrets(effective, format)
      if (mode === 'copy') {
        try {
          await navigator.clipboard.writeText(serialized)
          toast.success(`Copied ${env} as ${format}`)
        } catch {
          toast.error('Clipboard access denied')
        }
      } else {
        const ext = format === 'json' ? 'json' : format === 'shell' ? 'sh' : 'env'
        const mime = format === 'json' ? 'application/json' : 'text/plain'
        downloadText(`${app}-${env}.${ext}`, serialized, mime)
      }
    },
    [allRows, app],
  )

  const deleteKeyAcross = useCallback(
    (row: SecretMatrixRow) => {
      const targets = orderedEnvs.filter(
        (env) => capabilitiesByEnv[env]?.canWrite && row.cells[env]?.exists,
      )
      if (targets.length === 0) {
        toast.info(`No writable environment contains ${row.key}`)
        return
      }
      for (const env of targets) stageCell(env, row.key, null)
      toast.info(`Staged deletion of ${row.key} in ${targets.join(', ')}`)
    },
    [orderedEnvs, capabilitiesByEnv, stageCell],
  )

  // -------------------------------------------------------------- hotkeys
  useHotkey('/', () => {
    searchInputRef.current?.focus()
    searchInputRef.current?.select()
  })
  useHotkey('Mod+Shift+R', () => {
    setRevealAll((v) => !v)
    setRevealedCells({})
  })
  useHotkey('Mod+N', () => {
    if (tab === 'secrets' && visibleEnvs.length > 0) setDraftOpen(true)
  })
  useHotkey('Mod+I', () => setImportOpen(true))
  useHotkey('Mod+S', (e) => {
    e.preventDefault()
    if (stagedSummary.totalEdits > 0) setReviewOpen(true)
    else toast.info('No staged changes to commit')
  })

  // -------------------------------------------------------------- filtering / display rows
  const filteredRows = useMemo(() => {
    const q = (search.q ?? '').trim().toLowerCase()
    const searchValues = matchValues || revealAll || Object.values(revealedCells).some(Boolean)
    let out = allRows.filter((row) => {
      if (scope) {
        if (!row.key.startsWith(`${scope}/`)) return false
      }
      if (search.diff === 'differs' && row.diffStatus !== 'differs') return false
      if (search.diff === 'missing' && row.diffStatus !== 'missing') return false
      if (search.tag && !row.tags.includes(search.tag)) return false
      if (stagedOnly && !orderedEnvs.some((env) => row.cells[env]?.isDirty)) return false
      if (!q) return true
      if (row.key.toLowerCase().includes(q)) return true
      if (row.description.toLowerCase().includes(q)) return true
      if (row.sharedBundle?.toLowerCase().includes(q)) return true
      if (row.tags.some((t) => t.toLowerCase().includes(q))) return true
      if (searchValues) {
        for (const env of orderedEnvs) {
          if (row.cells[env]?.effectiveValue?.toLowerCase().includes(q)) return true
        }
      }
      return false
    })
    const sorted = [...out].sort((a, b) =>
      sortDesc ? b.key.localeCompare(a.key) : a.key.localeCompare(b.key),
    )
    return sorted
  }, [
    allRows,
    scope,
    search.diff,
    search.tag,
    search.q,
    stagedOnly,
    matchValues,
    orderedEnvs,
    sortDesc,
    revealAll,
    revealedCells,
  ])

  const displayItems = useMemo<DisplayItem[]>(() => {
    const prefix = scope ? `${scope}/` : ''
    const folders = new Map<string, { keys: number; subs: Set<string> }>()
    const items: DisplayItem[] = []
    for (const row of filteredRows) {
      const local = prefix ? row.key.slice(prefix.length) : row.key
      const slash = local.indexOf('/')
      if (slash > 0) {
        const name = local.slice(0, slash)
        const rest = local.slice(slash + 1)
        const entry = folders.get(name) ?? { keys: 0, subs: new Set<string>() }
        entry.keys += 1
        const subSlash = rest.indexOf('/')
        entry.subs.add(subSlash > 0 ? rest.slice(0, subSlash) : rest)
        folders.set(name, entry)
      } else {
        items.push({ kind: 'key', id: row.key, row })
      }
    }
    for (const [name, entry] of folders) {
      items.push({
        kind: 'folder',
        id: `folder:${prefix}${name}`,
        name,
        fullPath: `${prefix}${name}`,
        keyCount: entry.keys,
        folderCount: entry.subs.size,
      })
    }
    items.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1
      const an = a.kind === 'folder' ? a.name : a.row.key
      const bn = b.kind === 'folder' ? b.name : b.row.key
      return sortDesc ? bn.localeCompare(an) : an.localeCompare(bn)
    })
    return items
  }, [filteredRows, scope, sortDesc])

  const selectedKeyList = Object.keys(selectedKeys).filter((k) => selectedKeys[k])
  const detailRow = detailKey ? allRows.find((r) => r.key === detailKey) : undefined

  const rowVirtualizer = useVirtualizer({
    count: displayItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 40,
    overscan: 12,
  })

  const gridTemplate = `48px var(--key-col) repeat(${visibleEnvs.length}, minmax(220px, 1fr))`
  const minWidth = `calc(var(--key-col) + ${48 + visibleEnvs.length * 220}px)`

  const deleteApplication = async () => {
    for (const env of orderedEnvs) {
      await client.deleteKvMetadata(mount, buildEnvSubPath(app, env))
    }
    await queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(mount, app) })
    toast.success(`Deleted ${app}`)
    setDeleteAppOpen(false)
    void navigate({ to: '/' })
  }

  const deleteEnvConfirmed = async () => {
    if (!envToDelete) return
    await client.deleteKvMetadata(mount, buildEnvSubPath(app, envToDelete))
    await queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(mount, app) })
    toast.success(`Deleted ${envToDelete}`)
    setEnvToDelete(null)
  }

  const descriptionLine = [
    appMetadata.description || null,
    appMetadata.owner ? `Owner ${appMetadata.owner}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <TooltipProvider delay={250}>
      <PageWide className="pb-24">
        <PageHeader
          context={isSharedWorkspace ? `${mount} / shared /` : `${mount} /`}
          title={titleLabel}
          description={
            descriptionLine ? (
              <span style={{ hyphens: 'none' }}>
                {appMetadata.description}
                {appMetadata.description && appMetadata.owner ? ' · ' : ''}
                {appMetadata.owner ? (
                  <>
                    Owner <span className="whitespace-nowrap">{appMetadata.owner}</span>
                  </>
                ) : null}
              </span>
            ) : undefined
          }
          actions={
            <>
              {!isSharedWorkspace ? (
                <Popover>
                  <PopoverTrigger
                    render={<Button variant="pill" size="sm" disabled={orderedEnvs.length === 0} />}
                  >
                    <Layers /> Shared
                    {linkedSharedBundles.length > 0 ? (
                      <span className="font-mono text-2xs text-fg-muted tabular-nums">
                        {linkedSharedBundles.length}
                      </span>
                    ) : null}
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-auto p-3.5">
                    <SharedLinksPopover
                      mount={mount}
                      app={app}
                      environments={orderedEnvs}
                      appMetadata={appMetadata}
                      metadataByEnv={metadataByEnv}
                      capabilitiesByEnv={capabilitiesByEnv}
                      sharedSecretsByBundle={sharedSecretsByBundle}
                      onInvalidateEnv={invalidateEnv}
                      onStageSyncCopy={(incoming, bundle) => {
                        setStaged((prev) => mergeStagedChanges(prev, incoming, secretsByEnv))
                        toast.success(
                          `Staged materialized copies from shared/${bundle} — review & commit to apply`,
                        )
                      }}
                    />
                  </PopoverContent>
                </Popover>
              ) : null}
              <Popover>
                <PopoverTrigger
                  render={<Button variant="pill" size="sm" disabled={orderedEnvs.length === 0} />}
                >
                  <Terminal /> Connect
                </PopoverTrigger>
                <PopoverContent align="end" className="w-auto p-3.5">
                  <ConnectPopover
                    mount={mount}
                    app={app}
                    environments={orderedEnvs}
                    defaultEnv={search.env}
                    linkedShared={linkedSharedBundles}
                  />
                </PopoverContent>
              </Popover>
              <Popover>
                <PopoverTrigger
                  render={<Button variant="pill" size="sm" disabled={orderedEnvs.length === 0} />}
                >
                  <Share2 /> Share
                </PopoverTrigger>
                <PopoverContent align="end" className="w-auto p-3.5">
                  <SharePopover
                    mount={mount}
                    app={app}
                    environments={orderedEnvs}
                    secretsByEnv={secretsByEnv}
                  />
                </PopoverContent>
              </Popover>
              {primaryExportEnv ? (
                <EnvExportMenu
                  env={primaryExportEnv}
                  secrets={secretsByEnv[primaryExportEnv] ?? {}}
                  sharedSecrets={mergedSharedFlatByEnv[primaryExportEnv]}
                  comments={keyDescriptions}
                  appName={titleLabel}
                  variant="pill"
                  size="sm"
                />
              ) : null}
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={
                        isSharedWorkspace ? 'Shared bundle actions' : 'Application actions'
                      }
                    />
                  }
                >
                  <MoreHorizontal />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-56">
                  <DropdownMenuGroup>
                    <DropdownMenuItem onClick={() => setImportOpen(true)}>
                      <Upload /> Import .env…
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setAddEnvOpen(true)}>
                      <Plus /> Add environment…
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void refreshAll()}>
                      <RefreshCw
                        className={cn(
                          (secretsCombined.fetching || metadataCombined.fetching) && 'animate-spin',
                        )}
                      />{' '}
                      Refresh from OpenBao
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem destructive onClick={() => setDeleteAppOpen(true)}>
                    <Trash2 /> {isSharedWorkspace ? 'Delete shared bundle…' : 'Delete application…'}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          }
        />

        <Tabs value={tab} onValueChange={(v) => v && setTab(v as MatrixTab)}>
          <PageTabsList>
            {TABS.map((t) => (
              <PageTabsTrigger key={t.value} value={t.value}>
                {t.label}
              </PageTabsTrigger>
            ))}
          </PageTabsList>

          <PageTabsPanel value="secrets">
            {isSharedWorkspace ? (
              <SharedConsumersStrip
                mount={mount}
                bundle={titleLabel}
                environments={orderedEnvs}
                bundleSecretsByEnv={secretsByEnv}
              />
            ) : null}
            <SecretsTab
              {...{
                mount,
                app,
                orderedEnvs,
                visibleEnvs,
                hiddenEnvs,
                setHiddenEnvs,
                allRows,
                filteredRows,
                displayItems,
                isPending,
                envListError: envListQuery.isError ? envListQuery.error : null,
                onRetryEnvList: () => void envListQuery.refetch(),
                search,
                onSearchChange,
                scope,
                sortDesc,
                setSortDesc,
                allTags,
                stagedOnly,
                setStagedOnly,
                matchValues,
                setMatchValues,
                revealAll,
                setRevealAll: (v: boolean) => {
                  setRevealAll(v)
                  setRevealedCells({})
                },
                revealOnHover,
                setRevealOnHover,
                revealedCells,
                setRevealedCells,
                editingCell,
                setEditingCell,
                detailKey,
                setDetailKey,
                detailFocusEnv,
                setDetailFocusEnv,
                draftOpen,
                setDraftOpen,
                draftGenerated,
                setDraftGenerated,
                addEnvOpen,
                setAddEnvOpen,
                selectedKeys,
                setSelectedKeys,
                stageCell,
                revertCell,
                deleteKeyAcross,
                versionsByEnv,
                capabilitiesByEnv,
                secretsByEnv,
                metadataByEnv,
                invalidateEnv,
                onOpenImport: () => setImportOpen(true),
                onOpenHistory: goHistory,
                onOpenCompare: (from: string, to: string) => setTab('compare', { from, to }),
                onDeleteEnv: setEnvToDelete,
                searchInputRef,
                scrollRef,
                rowVirtualizer,
                gridTemplate,
                minWidth,
                detailRow,
                exportEnv,
                setStaged,
                staged,
                searchValue: searchDraft,
                onSearchValueChange: setSearchDraft,
              }}
            />
          </PageTabsPanel>

          <PageTabsPanel value="compare">
            <ComparePanel
              mount={mount}
              app={app}
              environments={orderedEnvs}
              secretsByEnv={secretsByEnv}
              versionsByEnv={versionsByEnv}
              capabilitiesByEnv={capabilitiesByEnv}
              sourceEnv={search.from}
              targetEnv={search.to}
              onSourceTargetChange={(from, to) => onSearchChange((prev) => ({ ...prev, from, to }))}
              onStagePromote={(targetEnv, updates) => {
                setStaged((prev) =>
                  mergeStagedChanges(prev, { [targetEnv]: updates }, secretsByEnv),
                )
                setTab('secrets')
                toast.success(`Staged ${Object.keys(updates).length} changes into ${targetEnv}`)
              }}
            />
          </PageTabsPanel>

          <PageTabsPanel value="history">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <EnvSegmented
                  value={histEnv ?? orderedEnvs[0] ?? ''}
                  onChange={(env) => {
                    setHistEnv(env)
                    onSearchChange((prev) => ({
                      ...prev,
                      histEnv: env,
                      vA: undefined,
                      vB: undefined,
                    }))
                  }}
                  options={orderedEnvs}
                />
              </div>

              {(histEnv ?? orderedEnvs[0]) ? (
                <VersionHistoryPanel
                  key={`${histEnv ?? orderedEnvs[0]}:${search.vA ?? ''}:${search.vB ?? ''}`}
                  mount={mount}
                  path={buildEnvSubPath(app, histEnv ?? orderedEnvs[0] ?? '')}
                  envLabel={histEnv ?? orderedEnvs[0]}
                  initialVersionA={search.vA}
                  initialVersionB={search.vB}
                />
              ) : (
                <p className="text-sm text-fg-muted">No environments yet.</p>
              )}
            </div>
          </PageTabsPanel>

          <PageTabsPanel value="activity">
            <ActivityPanel
              environments={orderedEnvs}
              metadataByEnv={metadataByEnv}
              pending={isPending}
              onInspectVersion={goHistory}
            />
          </PageTabsPanel>

          <PageTabsPanel value="insights">
            <InsightsPanel
              environments={orderedEnvs}
              rows={allRows}
              pending={isPending}
              onSelectKey={(key, env) => {
                setTab('secrets', { q: key, diff: undefined, tag: undefined, path: undefined })
                setSearchDraft(key)
                const targetEnv =
                  env ??
                  orderedEnvs.find((e) => !allRows.find((r) => r.key === key)?.cells[e]?.exists) ??
                  orderedEnvs[0]
                if (targetEnv) setEditingCell({ key, env: targetEnv })
                setDetailKey(key)
              }}
              onOpenCompare={(opts) =>
                setTab('compare', {
                  from: opts?.defaultSourceEnv,
                  to: opts?.defaultTargetEnv,
                })
              }
            />
          </PageTabsPanel>

          <PageTabsPanel value="settings">
            <SettingsTab
              mount={mount}
              app={app}
              environments={orderedEnvs}
              secretsByEnv={secretsByEnv}
              metadataByEnv={metadataByEnv}
              capabilitiesByEnv={capabilitiesByEnv}
              appMetadata={appMetadata}
              onAppDeleted={() => void navigate({ to: '/' })}
            />
          </PageTabsPanel>
        </Tabs>

        <StagedChangesDock
          mount={mount}
          app={app}
          staged={staged}
          secretsByEnv={secretsByEnv}
          versionsByEnv={versionsByEnv}
          reviewOpen={reviewOpen}
          onReviewOpenChange={setReviewOpen}
          onDiscardAll={() => {
            setStaged({})
            toast.info('Discarded all staged changes')
          }}
          onDiscardEnv={discardEnv}
          onRemoveStagedKey={revertCell}
          onEnvCommitted={onEnvCommitted}
          onReloadLatest={reloadLatest}
        />

        <BulkBar
          aboveDock={countStagedChanges(staged).totalEdits > 0}
          selected={selectedKeyList}
          visibleEnvs={visibleEnvs}
          capabilitiesByEnv={capabilitiesByEnv}
          allRows={allRows}
          onClear={() => setSelectedKeys({})}
          onDeleteFromEnv={(env) => {
            for (const key of selectedKeyList) stageCell(env, key, null)
            toast.info(`Staged deletion of ${selectedKeyList.length} keys in ${env}`)
            setSelectedKeys({})
          }}
          onExport={(env) => void exportEnv(env, 'dotenv', 'download', new Set(selectedKeyList))}
          onMove={(env, targetPath) => {
            for (const key of selectedKeyList) {
              const value = allRows.find((r) => r.key === key)?.cells[env]?.effectiveValue
              if (value !== undefined) stageCell(env, `${targetPath}/${key}`, value)
              stageCell(env, key, null)
            }
            setSelectedKeys({})
          }}
        />

        <EnvImportDialog
          open={importOpen}
          onOpenChange={setImportOpen}
          mount={mount}
          app={app}
          environments={orderedEnvs}
          secretsByEnv={secretsByEnv}
          versionsByEnv={versionsByEnv}
          capabilitiesByEnv={capabilitiesByEnv}
          defaultEnv={
            search.env ?? orderedEnvs.find((e) => capabilitiesByEnv[e]?.canWrite) ?? orderedEnvs[0]
          }
        />

        <AlertDialog open={deleteAppOpen} onOpenChange={setDeleteAppOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete {app}?</AlertDialogTitle>
              <AlertDialogDescription>
                Deletes every environment under {mount}/{app}, including all secret data and
                versions. This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <Button variant="outline" onClick={() => setDeleteAppOpen(false)}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={() => void deleteApplication()}>
                Delete application
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog open={envToDelete !== null} onOpenChange={(o) => !o && setEnvToDelete(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete {envToDelete}?</AlertDialogTitle>
              <AlertDialogDescription>
                Removes {mount}/{app}/{envToDelete} and all its versions.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <Button variant="outline" onClick={() => setEnvToDelete(null)}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={() => void deleteEnvConfirmed()}>
                Delete environment
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog
          open={navBlocker.status === 'blocked'}
          onOpenChange={(open) => {
            if (!open && navBlocker.status === 'blocked') {
              navBlocker.reset()
            }
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Discard uncommitted changes?</AlertDialogTitle>
              <AlertDialogDescription>
                You have {stagedSummary.totalEdits} staged{' '}
                {stagedSummary.totalEdits === 1 ? 'edit' : 'edits'} across {stagedSummary.envCount}{' '}
                {stagedSummary.envCount === 1 ? 'environment' : 'environments'} that have not been
                committed to OpenBao yet.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  if (navBlocker.status === 'blocked') navBlocker.reset()
                }}
              >
                Stay on page
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  setStaged({})
                  if (navBlocker.status === 'blocked') navBlocker.proceed()
                }}
              >
                Discard &amp; leave
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </PageWide>
    </TooltipProvider>
  )
}

/* ------------------------------------------------------------------ bulk bar */

function BulkBar({
  selected,
  visibleEnvs,
  capabilitiesByEnv,
  onClear,
  onDeleteFromEnv,
  onExport,
  onMove,
  aboveDock,
}: {
  selected: string[]
  visibleEnvs: string[]
  capabilitiesByEnv: Record<string, EnvCapabilities>
  allRows: SecretMatrixRow[]
  onClear: () => void
  onDeleteFromEnv: (env: string) => void
  onExport: (env: string) => void
  onMove: (env: string, targetPath: string) => void
  /** Stack above the staged-changes dock when both are visible. */
  aboveDock?: boolean
}) {
  const [movePath, setMovePath] = useState('')
  const [moveEnv, setMoveEnv] = useState('')
  if (selected.length === 0) return null
  const writable = visibleEnvs.filter((e) => capabilitiesByEnv[e]?.canWrite)
  return (
    <div
      className={cn(
        'pointer-events-none sticky z-40 mt-auto flex justify-center',
        aboveDock ? 'bottom-20' : 'bottom-4',
      )}
    >
      <div className="pointer-events-auto w-[min(720px,94%)]">
        <div className="flex h-12 flex-wrap items-center gap-2 rounded-lg border border-hairline-strong bg-surface-elevated px-3 shadow-float">
          <span className="text-sm text-fg">
            <span className="font-medium tabular-nums">{selected.length}</span> selected
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(selected.join('\n'))
                toast.success('Copied key names')
              } catch {
                toast.error('Clipboard access denied')
              }
            }}
          >
            <Copy /> Copy keys
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="secondary" size="sm" />}>
              <Download /> Export selected
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Export .env from</DropdownMenuLabel>
                {visibleEnvs.map((env) => (
                  <DropdownMenuItem key={env} onClick={() => onExport(env)}>
                    {env}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="secondary" size="sm" disabled={writable.length === 0} />}
            >
              <Trash2 /> Delete from env…
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Stage deletion in</DropdownMenuLabel>
                {writable.map((env) => (
                  <DropdownMenuItem key={env} onClick={() => onDeleteFromEnv(env)}>
                    {env}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <Popover>
            <PopoverTrigger
              render={<Button variant="secondary" size="sm" disabled={writable.length === 0} />}
            >
              Move to path…
            </PopoverTrigger>
            <PopoverContent align="center" className="w-72 space-y-2.5">
              <div className="space-y-1.5">
                <Label>Source environment</Label>
                <div className="flex flex-wrap gap-1">
                  {writable.map((env) => (
                    <button
                      key={env}
                      type="button"
                      onClick={() => setMoveEnv(env)}
                      className={cn(
                        'cursor-pointer rounded border px-2 py-1 text-xs',
                        moveEnv === env
                          ? 'border-hairline-strong bg-surface-hover text-fg'
                          : 'border-hairline text-fg-muted hover:text-fg',
                      )}
                    >
                      {env}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>New path prefix</Label>
                <Input
                  value={movePath}
                  onChange={(e) => setMovePath(e.target.value)}
                  placeholder="aws"
                  className="font-mono"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  size="sm"
                  disabled={!moveEnv || !movePath.trim()}
                  onClick={() => onMove(moveEnv, movePath.trim().replace(/^\/+|\/+$/g, ''))}
                >
                  Move {selected.length} keys
                </Button>
              </div>
            </PopoverContent>
          </Popover>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClear}
            aria-label="Clear selection"
            className="ml-auto"
          >
            <X />
          </Button>
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ secrets tab */

interface SecretsTabProps {
  mount: string
  app: string
  orderedEnvs: string[]
  visibleEnvs: string[]
  hiddenEnvs: Record<string, boolean>
  setHiddenEnvs: React.Dispatch<React.SetStateAction<Record<string, boolean>>>
  allRows: SecretMatrixRow[]
  filteredRows: SecretMatrixRow[]
  displayItems: DisplayItem[]
  isPending: boolean
  envListError: unknown
  onRetryEnvList: () => void
  search: MatrixSearch
  onSearchChange: KvMatrixWorkspaceProps['onSearchChange']
  scope: string
  sortDesc: boolean
  setSortDesc: React.Dispatch<React.SetStateAction<boolean>>
  allTags: string[]
  stagedOnly: boolean
  setStagedOnly: React.Dispatch<React.SetStateAction<boolean>>
  matchValues: boolean
  setMatchValues: React.Dispatch<React.SetStateAction<boolean>>
  revealAll: boolean
  setRevealAll: (v: boolean) => void
  revealOnHover: boolean
  setRevealOnHover: React.Dispatch<React.SetStateAction<boolean>>
  revealedCells: Record<string, boolean>
  setRevealedCells: React.Dispatch<React.SetStateAction<Record<string, boolean>>>
  editingCell: { key: string; env: string } | null
  setEditingCell: React.Dispatch<React.SetStateAction<{ key: string; env: string } | null>>
  detailKey: string | null
  setDetailKey: (k: string | null) => void
  detailFocusEnv: string | undefined
  setDetailFocusEnv: (e: string | undefined) => void
  draftOpen: boolean
  setDraftOpen: React.Dispatch<React.SetStateAction<boolean>>
  draftGenerated: string | null
  setDraftGenerated: (v: string | null) => void
  addEnvOpen: boolean
  setAddEnvOpen: React.Dispatch<React.SetStateAction<boolean>>
  selectedKeys: Record<string, boolean>
  setSelectedKeys: React.Dispatch<React.SetStateAction<Record<string, boolean>>>
  stageCell: (env: string, key: string, value: string | null) => void
  revertCell: (env: string, key: string) => void
  deleteKeyAcross: (row: SecretMatrixRow) => void
  versionsByEnv: Record<string, number>
  capabilitiesByEnv: Record<string, EnvCapabilities>
  secretsByEnv: Record<string, Record<string, string>>
  metadataByEnv: Record<string, KvMetadata | null | undefined>
  invalidateEnv: (env: string) => Promise<void> | void
  onOpenImport: () => void
  onOpenHistory: (env: string, version?: number) => void
  onOpenCompare: (from: string, to: string) => void
  onDeleteEnv: (env: string) => void
  searchInputRef: React.RefObject<HTMLInputElement | null>
  scrollRef: React.RefObject<HTMLDivElement | null>
  rowVirtualizer: ReturnType<typeof useVirtualizer<HTMLDivElement, Element>>
  gridTemplate: string
  minWidth: string
  detailRow: SecretMatrixRow | undefined
  exportEnv: (
    env: string,
    format: ExportFormat,
    mode: 'copy' | 'download',
    keysFilter?: Set<string>,
  ) => Promise<void>
  setStaged: React.Dispatch<React.SetStateAction<StagedChanges>>
  staged: StagedChanges
  searchValue: string
  onSearchValueChange: (v: string) => void
}

/** Legend lives behind a "?" popover beside the key count, not as an always-on row. */
function LegendPopover() {
  return (
    <Popover>
      <PopoverTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label="Key legend" title="Legend" />}
      >
        <CircleHelp />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 p-3">
        <div className="space-y-1.5 text-xs text-fg-muted">
          <p className="flex items-center gap-1.5">
            <span className="inline-block size-1.5 shrink-0 rounded-full bg-warning" />
            Differs between environments
          </p>
          <p className="flex items-center gap-1.5">
            <span className="inline-block size-1.5 shrink-0 rounded-full bg-danger" />
            Missing in some environments
          </p>
          <p className="flex items-center gap-1.5">
            <StickyNote className="size-3 shrink-0 text-fg-subtle" />
            Has description or tags
          </p>
          <p className="flex items-center gap-1.5">
            <span className="inline-block size-1.5 shrink-0 rounded-sm bg-warning/25 ring-1 ring-warning/40" />
            Staged change, not yet committed
          </p>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function SecretsTab(props: SecretsTabProps) {
  const {
    mount,
    app,
    orderedEnvs,
    visibleEnvs,
    hiddenEnvs,
    setHiddenEnvs,
    allRows,
    displayItems,
    isPending,
    envListError,
    onRetryEnvList,
    search,
    onSearchChange,
    scope,
    sortDesc,
    setSortDesc,
    allTags,
    stagedOnly,
    setStagedOnly,
    matchValues,
    setMatchValues,
    revealAll,
    setRevealAll,
    revealOnHover,
    setRevealOnHover,
    revealedCells,
    setRevealedCells,
    editingCell,
    setEditingCell,
    detailKey,
    setDetailKey,
    detailFocusEnv,
    setDetailFocusEnv,
    draftOpen,
    setDraftOpen,
    draftGenerated,
    setDraftGenerated,
    addEnvOpen,
    setAddEnvOpen,
    selectedKeys,
    setSelectedKeys,
    stageCell,
    revertCell,
    deleteKeyAcross,
    versionsByEnv,
    capabilitiesByEnv,
    secretsByEnv,
    metadataByEnv,
    invalidateEnv,
    onOpenImport,
    onOpenHistory,
    onOpenCompare,
    onDeleteEnv,
    searchInputRef,
    scrollRef,
    rowVirtualizer,
    gridTemplate,
    minWidth,
    detailRow,
    exportEnv,
    setStaged,
    staged,
    searchValue,
    onSearchValueChange,
  } = props

  const searchDraftLocal = searchValue
  const setSearchDraftLocal = onSearchValueChange

  const scopeSegments = scope ? scope.split('/').filter(Boolean) : []
  const hasFilters = Boolean(
    search.q || (search.diff && search.diff !== 'all') || search.tag || stagedOnly || matchValues,
  )

  const clearFilters = () => {
    setSearchDraftLocal('')
    setStagedOnly(false)
    setMatchValues(false)
    onSearchChange((prev) => ({ ...prev, q: undefined, diff: undefined, tag: undefined }))
  }

  const openDetail = (key: string, focusEnv?: string) => {
    setDetailFocusEnv(focusEnv)
    setDetailKey(detailKey === key ? null : key)
  }

  // Under 640px the matrix becomes a stacked one-env-at-a-time list.
  const [isMobile, setIsMobile] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)')
    const update = () => setIsMobile(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  const [mobileEnv, setMobileEnv] = useState('')
  const effectiveMobileEnv =
    orderedEnvs.find((e) => e === mobileEnv) ?? visibleEnvs[0] ?? orderedEnvs[0] ?? ''

  return (
    <div className="space-y-3">
      {/* sub-path breadcrumb (only when scoped into a folder) */}
      {scopeSegments.length > 0 ? (
        <div className="flex items-center">
          <span className="inline-flex items-center gap-1 font-mono text-xs text-fg-muted">
            <button
              type="button"
              className="cursor-pointer rounded-sm px-1 py-0.5 hover:bg-surface-hover hover:text-fg"
              onClick={() => onSearchChange((p) => ({ ...p, path: undefined }))}
              title="Application root"
            >
              ~/
            </button>
            {scopeSegments.map((seg, i) => (
              <span key={i} className="inline-flex items-center">
                <button
                  type="button"
                  className="cursor-pointer rounded-sm px-1 py-0.5 hover:bg-surface-hover hover:text-fg"
                  onClick={() =>
                    onSearchChange((p) => ({
                      ...p,
                      path: scopeSegments.slice(0, i + 1).join('/'),
                    }))
                  }
                >
                  {seg}
                </button>
                <span className="text-fg-subtle">/</span>
              </span>
            ))}
          </span>
        </div>
      ) : null}

      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
          <input
            ref={searchInputRef}
            value={searchDraftLocal}
            onChange={(e) => setSearchDraftLocal(e.target.value)}
            placeholder="Search keys or values"
            className="flex h-8 w-full rounded-md border border-hairline bg-surface pr-8 pl-8 text-sm text-fg transition-colors placeholder:text-fg-subtle hover:border-hairline-strong focus-visible:border-accent/50 focus-visible:ring-2 focus-visible:ring-accent/20 focus-visible:outline-none"
            aria-label="Search keys or values"
          />
          {searchDraftLocal ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearchDraftLocal('')}
              className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-fg-subtle hover:text-fg"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>

        {/* Mobile toolbar: search + one overflow menu */}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="secondary"
                size="sm"
                className="shrink-0 sm:hidden"
                aria-label="Secrets actions"
              />
            }
          >
            <MoreHorizontal />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-[70vh] min-w-56 overflow-y-auto">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Secrets</DropdownMenuLabel>
              <DropdownMenuItem
                onClick={() => setDraftOpen(true)}
                disabled={orderedEnvs.length === 0 || draftOpen}
              >
                <Plus /> New secret
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setRevealAll(!revealAll)}>
                {revealAll ? <EyeOff /> : <Eye />} {revealAll ? 'Mask' : 'Reveal'}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onOpenImport}>
                <Upload /> Import .env…
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Filter</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => onSearchChange((p) => ({ ...p, diff: undefined }))}>
                All keys{' '}
                {(search.diff ?? 'all') === 'all' ? (
                  <Check className="ml-auto size-3.5 text-accent" />
                ) : null}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSearchChange((p) => ({ ...p, diff: 'differs' }))}>
                Differs{' '}
                {search.diff === 'differs' ? (
                  <Check className="ml-auto size-3.5 text-accent" />
                ) : null}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSearchChange((p) => ({ ...p, diff: 'missing' }))}>
                Missing somewhere{' '}
                {search.diff === 'missing' ? (
                  <Check className="ml-auto size-3.5 text-accent" />
                ) : null}
              </DropdownMenuItem>
              <DropdownMenuCheckboxItem
                checked={stagedOnly}
                onCheckedChange={(c) => setStagedOnly(Boolean(c))}
              >
                Has staged changes
              </DropdownMenuCheckboxItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Sort</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setSortDesc(false)}>
                Key A–Z {!sortDesc ? <Check className="ml-auto size-3.5 text-accent" /> : null}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setSortDesc(true)}>
                Key Z–A {sortDesc ? <Check className="ml-auto size-3.5 text-accent" /> : null}
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Environments</DropdownMenuLabel>
              {orderedEnvs.map((env) => (
                <DropdownMenuCheckboxItem
                  key={env}
                  checked={!hiddenEnvs[env]}
                  onCheckedChange={(checked) =>
                    setHiddenEnvs((prev) => ({ ...prev, [env]: !checked }))
                  }
                >
                  <EnvLabel env={env} className="text-xs" />
                </DropdownMenuCheckboxItem>
              ))}
              <DropdownMenuCheckboxItem
                checked={revealOnHover}
                onCheckedChange={(c) => setRevealOnHover(Boolean(c))}
              >
                Reveal values on hover
              </DropdownMenuCheckboxItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <span className="hidden sm:contents">
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="secondary" size="sm" />}>
              {visibleEnvs.length === orderedEnvs.length
                ? 'View'
                : `${visibleEnvs.length}/${orderedEnvs.length} environments`}
              <ChevronDown />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-48">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Show environments</DropdownMenuLabel>
                {orderedEnvs.map((env) => (
                  <DropdownMenuCheckboxItem
                    key={env}
                    checked={!hiddenEnvs[env]}
                    onCheckedChange={(checked) =>
                      setHiddenEnvs((prev) => ({ ...prev, [env]: !checked }))
                    }
                  >
                    <EnvLabel env={env} className="text-xs" />
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem
                checked={revealOnHover}
                onCheckedChange={(c) => setRevealOnHover(Boolean(c))}
              >
                Reveal values on hover
              </DropdownMenuCheckboxItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="secondary" size="sm" />}>
              <SlidersHorizontal /> Filter
              {hasFilters ? (
                <span className="size-1.5 rounded-full bg-accent" aria-label="Filters active" />
              ) : null}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-56">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Show only</DropdownMenuLabel>
                <DropdownMenuItem
                  onClick={() => onSearchChange((p) => ({ ...p, diff: undefined }))}
                >
                  All keys{' '}
                  {(search.diff ?? 'all') === 'all' ? (
                    <Check className="ml-auto size-3.5 text-accent" />
                  ) : null}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => onSearchChange((p) => ({ ...p, diff: 'differs' }))}
                >
                  Differs{' '}
                  {search.diff === 'differs' ? (
                    <Check className="ml-auto size-3.5 text-accent" />
                  ) : null}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => onSearchChange((p) => ({ ...p, diff: 'missing' }))}
                >
                  Missing somewhere{' '}
                  {search.diff === 'missing' ? (
                    <Check className="ml-auto size-3.5 text-accent" />
                  ) : null}
                </DropdownMenuItem>
                <DropdownMenuCheckboxItem
                  checked={stagedOnly}
                  onCheckedChange={(c) => setStagedOnly(Boolean(c))}
                >
                  Has staged changes
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={matchValues}
                  onCheckedChange={(c) => setMatchValues(Boolean(c))}
                >
                  Match secret values
                </DropdownMenuCheckboxItem>
              </DropdownMenuGroup>
              {allTags.length > 0 ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Tagged</DropdownMenuLabel>
                    <DropdownMenuItem
                      onClick={() => onSearchChange((p) => ({ ...p, tag: undefined }))}
                    >
                      Any tag{' '}
                      {!search.tag ? <Check className="ml-auto size-3.5 text-accent" /> : null}
                    </DropdownMenuItem>
                    {allTags.map((tag) => (
                      <DropdownMenuItem
                        key={tag}
                        onClick={() =>
                          onSearchChange((p) => ({ ...p, tag: p.tag === tag ? undefined : tag }))
                        }
                      >
                        {tag}{' '}
                        {search.tag === tag ? (
                          <Check className="ml-auto size-3.5 text-accent" />
                        ) : null}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="secondary" size="sm" />}>
              Sort: Key {sortDesc ? <ArrowDown /> : <ArrowUp />}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Sort keys</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => setSortDesc(false)}>
                  Key A–Z {!sortDesc ? <Check className="ml-auto size-3.5 text-accent" /> : null}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setSortDesc(true)}>
                  Key Z–A {sortDesc ? <Check className="ml-auto size-3.5 text-accent" /> : null}
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          {hasFilters ? (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              Reset filters
            </Button>
          ) : null}
        </span>

        <div className="ml-auto hidden items-center gap-3 sm:flex">
          <span className="inline-flex items-center gap-1">
            <span className="text-xs text-fg-subtle tabular-nums">
              {isPending ? '…' : `${allRows.length} ${allRows.length === 1 ? 'key' : 'keys'}`}
            </span>
            {!isPending && allRows.length > 0 ? <LegendPopover /> : null}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setRevealAll(!revealAll)}
            title="Shortcut ⌘⇧R"
          >
            {revealAll ? <EyeOff /> : <Eye />} {revealAll ? 'Mask' : 'Reveal'}
          </Button>

          <div className="flex items-stretch">
            <Button
              size="sm"
              onClick={() => setDraftOpen(true)}
              disabled={orderedEnvs.length === 0 || draftOpen}
              className="rounded-r-none border-r-0"
            >
              <Plus /> New secret
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    size="sm"
                    aria-label="More new secret options"
                    className="rounded-l-none border-l border-accent/25 px-1.5"
                  />
                }
              >
                <ChevronDown />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                  <DropdownMenuItem onClick={onOpenImport}>
                    <Upload /> Import .env…
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setAddEnvOpen(true)}>
                    <Plus /> Add environment…
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      setDraftGenerated(generateCryptoSecret({ preset: 'hex32' }))
                      setDraftOpen(true)
                    }}
                  >
                    <Settings2 /> Generate secret
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {envListError ? (
        <div className="flex items-center justify-between gap-3 rounded-md border border-danger/35 bg-danger/10 px-3 py-2.5 text-xs text-danger">
          <span>
            {envListError instanceof Error ? envListError.message : 'Failed to list environments.'}
          </span>
          <Button variant="secondary" size="xs" onClick={onRetryEnvList}>
            Retry
          </Button>
        </div>
      ) : null}

      {orderedEnvs.length === 0 && !isPending ? (
        <TableShell>
          <EmptyState
            icon={<Plus className="size-5" />}
            title="No environments yet"
            description={`Add an environment such as development, staging or production to start managing secrets under ${app}.`}
            action={
              <Popover open={addEnvOpen} onOpenChange={setAddEnvOpen}>
                <PopoverTrigger render={<Button size="sm" />} />
                <PopoverContent align="start" className="w-auto p-3.5">
                  <AddEnvPopover
                    mount={mount}
                    app={app}
                    existingEnvironments={orderedEnvs}
                    secretsByEnv={secretsByEnv}
                    onClose={() => setAddEnvOpen(false)}
                  />
                </PopoverContent>
              </Popover>
            }
            className="border-0"
          />
        </TableShell>
      ) : isMobile ? (
        <MobileSecretsList
          mount={mount}
          app={app}
          env={effectiveMobileEnv}
          environments={orderedEnvs}
          onEnvChange={setMobileEnv}
          items={displayItems}
          isPending={isPending}
          allRowsCount={allRows.length}
          detailKey={detailKey}
          detailRow={detailRow}
          onToggleDetail={openDetail}
          onOpenFolder={(path) => onSearchChange((p) => ({ ...p, path }))}
          onResetFilters={clearFilters}
          revealAll={revealAll}
          revealedCells={revealedCells}
          onToggleReveal={(env, key) =>
            setRevealedCells((prev) => ({
              ...prev,
              [`${env}:${key}`]: !(prev[`${env}:${key}`] ?? revealAll),
            }))
          }
          capabilitiesByEnv={capabilitiesByEnv}
          secretsByEnv={secretsByEnv}
          versionsByEnv={versionsByEnv}
          metadataByEnv={metadataByEnv}
          onStageValue={stageCell}
          onDeleteKey={deleteKeyAcross}
          onViewHistory={onOpenHistory}
          onCloseDetail={() => setDetailKey(null)}
          invalidateEnv={invalidateEnv}
          draftOpen={draftOpen}
          existingKeys={new Set(allRows.map((r) => r.key))}
          scope={scope}
          onDraftCancel={() => setDraftOpen(false)}
          onDraftStage={(scopedKey, value) => {
            setStaged((prev) =>
              setStagedCellValue(
                prev,
                effectiveMobileEnv,
                scopedKey,
                value,
                secretsByEnv[effectiveMobileEnv]?.[scopedKey],
              ),
            )
            setDraftOpen(false)
            toast.success(`Staged ${scopedKey}`)
          }}
        />
      ) : (
        <TableShell>
          <div ref={scrollRef} className="max-h-[calc(100dvh-15rem)] overflow-auto">
            <div style={{ minWidth }}>
              {/* header */}
              <div
                className="sticky top-0 z-30 grid h-10 border-b border-hairline-strong bg-surface-elevated"
                style={{ gridTemplateColumns: gridTemplate }}
                role="row"
              >
                <div className="sticky left-0 z-40 flex items-center justify-end border-r border-hairline bg-surface-elevated px-2">
                  <span className="text-2xs font-medium tabular-nums text-fg-subtle">#</span>
                </div>
                <div className="sticky left-12 z-40 flex items-center border-r border-hairline-strong bg-surface-elevated px-3">
                  <button
                    type="button"
                    onClick={() => setSortDesc((v) => !v)}
                    className="inline-flex cursor-pointer items-center gap-1 text-2xs font-medium tracking-[0.04em] text-fg-muted uppercase transition-colors hover:text-fg"
                    title="Toggle key sort"
                  >
                    Key
                    {sortDesc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />}
                  </button>
                </div>

                {visibleEnvs.map((env) => (
                  <EnvHeaderCell
                    key={env}
                    env={env}
                    version={versionsByEnv[env] ?? 0}
                    caps={capabilitiesByEnv[env]}
                    stagedCount={Object.keys(staged[env] ?? {}).length}
                    draftOpen={draftOpen}
                    onCopyEnv={() => void exportEnv(env, 'dotenv', 'copy')}
                    onDownloadEnv={() => void exportEnv(env, 'dotenv', 'download')}
                    onViewHistory={() => onOpenHistory(env)}
                    onCompareWith={(other) => onOpenCompare(env, other)}
                    onRename={() => onSearchChange((p) => ({ ...p, tab: 'settings' }))}
                    onDeleteEnv={() => onDeleteEnv(env)}
                    allEnvs={orderedEnvs}
                  />
                ))}
              </div>

              {draftOpen ? (
                <DraftRow
                  initialValue={draftGenerated ?? undefined}
                  onConsumedInitial={() => setDraftGenerated(null)}
                  envs={visibleEnvs}
                  capabilitiesByEnv={capabilitiesByEnv}
                  existingKeys={new Set(allRows.map((r) => r.key))}
                  scope={scope}
                  gridTemplate={gridTemplate}
                  onCancel={() => setDraftOpen(false)}
                  onStage={(key, values) => {
                    setStaged((prev) => {
                      let next = prev
                      for (const [env, value] of Object.entries(values)) {
                        next = setStagedCellValue(next, env, key, value, secretsByEnv[env]?.[key])
                      }
                      return next
                    })
                    setDraftOpen(false)
                    toast.success(`Staged ${key}`)
                  }}
                />
              ) : null}

              {isPending ? (
                <div aria-busy="true">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div
                      key={i}
                      className="grid h-10 items-center border-b border-hairline px-3"
                      style={{ gridTemplateColumns: gridTemplate }}
                    >
                      <div className="col-span-2 flex items-center gap-3">
                        <div className="h-3 w-8 animate-pulse rounded-sm bg-surface-hover" />
                        <div className="h-3 w-44 animate-pulse rounded-sm bg-surface-hover" />
                      </div>
                      {visibleEnvs.map((env) => (
                        <div key={env} className="px-3">
                          <div className="h-3 w-32 animate-pulse rounded-sm bg-surface-hover" />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              ) : allRows.length === 0 && orderedEnvs.length > 0 ? (
                <div className="px-4 py-2">
                  <EmptyState
                    icon={<Plus className="size-5" />}
                    title="No secrets yet"
                    description="Add your first secret or import a .env file."
                    action={
                      <span className="flex gap-2">
                        <Button size="sm" onClick={() => setDraftOpen(true)}>
                          <Plus /> New secret
                        </Button>
                        <Button variant="secondary" size="sm" onClick={onOpenImport}>
                          <Upload /> Import .env
                        </Button>
                      </span>
                    }
                    className="border-0"
                  />
                </div>
              ) : displayItems.length === 0 ? (
                <div className="flex flex-col items-start gap-2 px-6 py-12">
                  <p className="text-sm font-medium text-fg">No keys match these filters</p>
                  <p className="text-xs text-fg-muted">
                    Clear search or switch the filter back to all keys.
                  </p>
                  <Button variant="secondary" size="sm" onClick={clearFilters}>
                    Reset filters
                  </Button>
                </div>
              ) : (
                <div className="relative" style={{ height: rowVirtualizer.getTotalSize() }}>
                  {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                    const item = displayItems[virtualRow.index]
                    if (!item) return null
                    const index = virtualRow.index
                    return (
                      <div
                        key={item.id}
                        data-index={virtualRow.index}
                        ref={rowVirtualizer.measureElement}
                        className="group/row absolute top-0 left-0 w-full"
                        style={{ transform: `translateY(${virtualRow.start}px)` } as CSSProperties}
                      >
                        {item.kind === 'folder' ? (
                          <button
                            type="button"
                            onClick={() => onSearchChange((p) => ({ ...p, path: item.fullPath }))}
                            className="grid h-10 w-full cursor-pointer items-center border-b border-hairline text-left transition-colors hover:bg-row-hover"
                            style={{ gridTemplateColumns: gridTemplate }}
                          >
                            <span className="flex items-center justify-end pr-2 text-2xs text-fg-subtle tabular-nums">
                              {index + 1}
                            </span>
                            <span className="sticky left-12 flex min-w-0 items-center gap-1.5 border-r border-hairline bg-surface px-3 group-hover/row:bg-row-hover">
                              <ChevronRight className="size-3.5 shrink-0 text-fg-subtle" />
                              <Folder className="size-3.5 shrink-0 text-fg-subtle" />
                              <span className="truncate font-mono text-sm">{item.name}</span>
                            </span>
                            {visibleEnvs.map((env) => (
                              <span
                                key={env}
                                className="flex items-center justify-center border-r border-hairline text-2xs text-fg-subtle tabular-nums last:border-r-0"
                              >
                                {item.folderCount} {item.folderCount === 1 ? 'folder' : 'folders'} ·{' '}
                                {item.keyCount} {item.keyCount === 1 ? 'key' : 'keys'}
                              </span>
                            ))}
                          </button>
                        ) : (
                          <>
                            <div
                              className={cn(
                                'grid h-10 border-b border-hairline transition-colors hover:bg-row-hover',
                                detailKey === item.row.key && 'bg-row-hover',
                              )}
                              style={{ gridTemplateColumns: gridTemplate }}
                              role="row"
                            >
                              <div className="relative flex items-center justify-center border-r border-hairline">
                                <span className="text-2xs text-fg-subtle tabular-nums group-hover/row:opacity-0">
                                  {index + 1}
                                </span>
                                <span className="absolute opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100">
                                  <Checkbox
                                    checked={Boolean(selectedKeys[item.row.key])}
                                    onCheckedChange={(c) =>
                                      setSelectedKeys((prev) => ({
                                        ...prev,
                                        [item.row.key]: Boolean(c),
                                      }))
                                    }
                                    aria-label={`Select ${item.row.key}`}
                                  />
                                </span>
                              </div>

                              <div className="sticky left-12 z-10 flex min-w-0 items-center gap-1.5 border-r border-hairline-strong bg-surface px-3 group-hover/row:bg-row-hover">
                                <button
                                  type="button"
                                  onClick={() => openDetail(item.row.key)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') openDetail(item.row.key)
                                  }}
                                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                                  title={item.row.key}
                                >
                                  <span className="truncate font-mono text-sm text-fg">
                                    {item.row.key}
                                  </span>
                                  {item.row.sharedBundle ? (
                                    <Tooltip>
                                      <TooltipTrigger
                                        render={<span />}
                                        className="inline-flex shrink-0 cursor-help items-center gap-0.5 rounded-sm border border-hairline bg-surface-elevated px-1 py-px font-mono text-2xs text-fg-subtle"
                                      >
                                        <Link2 className="size-2.5" />
                                        {item.row.sharedBundle}
                                      </TooltipTrigger>
                                      <TooltipContent>
                                        {item.row.isInheritedOnly
                                          ? `Inherited from shared/${item.row.sharedBundle}. Edit any cell to create a local app override.`
                                          : `Linked to shared/${item.row.sharedBundle} with local app override(s).`}
                                      </TooltipContent>
                                    </Tooltip>
                                  ) : null}
                                  {item.row.diffStatus === 'differs' ? (
                                    <Tooltip>
                                      <TooltipTrigger
                                        render={<span />}
                                        className="inline-flex cursor-help"
                                      >
                                        <span
                                          className="inline-block size-1.5 rounded-full bg-warning"
                                          aria-label="Values differ across environments"
                                        />
                                      </TooltipTrigger>
                                      <TooltipContent>
                                        Values differ across environments
                                      </TooltipContent>
                                    </Tooltip>
                                  ) : item.row.diffStatus === 'missing' ? (
                                    <Tooltip>
                                      <TooltipTrigger
                                        render={<span />}
                                        className="inline-flex cursor-help"
                                      >
                                        <span
                                          className="inline-block size-1.5 rounded-full bg-danger"
                                          aria-label="Missing in some environments"
                                        />
                                      </TooltipTrigger>
                                      <TooltipContent>Missing in some environments</TooltipContent>
                                    </Tooltip>
                                  ) : null}
                                  {item.row.description || item.row.tags.length > 0 ? (
                                    <Tooltip>
                                      <TooltipTrigger
                                        render={<span />}
                                        className="inline-flex cursor-help text-fg-subtle"
                                      >
                                        <StickyNote
                                          className="size-3"
                                          aria-label="Has description or tags"
                                        />
                                      </TooltipTrigger>
                                      <TooltipContent>
                                        <div className="max-w-xs">
                                          {item.row.description ? (
                                            <p>{item.row.description}</p>
                                          ) : null}
                                          {item.row.tags.length > 0 ? (
                                            <p className="text-fg-muted">
                                              {item.row.tags.join(' · ')}
                                            </p>
                                          ) : null}
                                        </div>
                                      </TooltipContent>
                                    </Tooltip>
                                  ) : null}
                                </button>
                                <RowActions className="absolute top-1/2 right-1 shrink-0 -translate-y-1/2 bg-row px-0.5 group-hover/row:bg-row-hover">
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    title="Copy key name"
                                    onClick={async () => {
                                      try {
                                        await navigator.clipboard.writeText(item.row.key)
                                        toast.success('Copied key name')
                                      } catch {
                                        toast.error('Clipboard access denied')
                                      }
                                    }}
                                  >
                                    <Copy />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    title="View history"
                                    onClick={() => onOpenHistory(orderedEnvs[0] ?? '')}
                                  >
                                    <History />
                                  </Button>
                                </RowActions>
                              </div>

                              {visibleEnvs.map((env) => {
                                const cell = item.row.cells[env]
                                if (!cell)
                                  return <span key={env} className="border-r border-hairline" />
                                const cellKey = `${env}:${item.row.key}`
                                return (
                                  <MatrixValueCell
                                    key={env}
                                    row={item.row}
                                    env={env}
                                    cell={cell}
                                    caps={
                                      capabilitiesByEnv[env] ?? {
                                        canRead: false,
                                        canWrite: false,
                                        canWriteMeta: false,
                                        canDelete: false,
                                      }
                                    }
                                    isRevealed={revealedCells[cellKey] ?? revealAll}
                                    revealOnHover={revealOnHover}
                                    isEditing={
                                      editingCell?.key === item.row.key && editingCell.env === env
                                    }
                                    onToggleReveal={() =>
                                      setRevealedCells((prev) => ({
                                        ...prev,
                                        [cellKey]: !(prev[cellKey] ?? revealAll),
                                      }))
                                    }
                                    onStartEdit={() => setEditingCell({ key: item.row.key, env })}
                                    onCancelEdit={() => setEditingCell(null)}
                                    onStage={(v) => stageCell(env, item.row.key, v)}
                                    onRevert={() => revertCell(env, item.row.key)}
                                    onOpenDetail={() => openDetail(item.row.key, env)}
                                  />
                                )
                              })}
                            </div>

                            {detailKey === item.row.key && detailRow ? (
                              <RowDetailPanel
                                mount={mount}
                                app={app}
                                row={detailRow}
                                environments={orderedEnvs}
                                secretsByEnv={secretsByEnv}
                                versionsByEnv={versionsByEnv}
                                metadataByEnv={metadataByEnv}
                                capabilitiesByEnv={capabilitiesByEnv}
                                onStageValue={stageCell}
                                onDeleteKey={deleteKeyAcross}
                                focusEnv={detailFocusEnv}
                                onViewHistory={(env) => onOpenHistory(env)}
                                onClose={() => setDetailKey(null)}
                                invalidateEnv={invalidateEnv}
                              />
                            ) : null}
                          </>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </TableShell>
      )}
    </div>
  )
}

/* ------------------------------------------------------------ mobile list */

function MobileDraftRow({
  env,
  existingKeys,
  scope,
  onCancel,
  onStage,
}: {
  env: string
  existingKeys: Set<string>
  scope: string
  onCancel: () => void
  onStage: (scopedKey: string, value: string) => void
}) {
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const submit = () => {
    const trimmed = key.trim()
    const scopedKey = scope ? `${scope}/${trimmed}` : trimmed
    if (!trimmed) return setError('Enter a key name.')
    if (/\s/.test(trimmed)) return setError('Key names cannot contain spaces.')
    if (existingKeys.has(scopedKey)) return setError(`"${scopedKey}" already exists.`)
    onStage(scopedKey, value)
  }
  return (
    <div className="space-y-2 rounded-lg border border-hairline bg-surface-elevated px-3 py-3">
      <Input
        autoFocus
        value={key}
        onChange={(e) => setKey(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit()
          if (e.key === 'Escape') onCancel()
        }}
        placeholder="KEY_NAME"
        className="h-8 font-mono"
        aria-label="New key name"
      />
      <Input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit()
          if (e.key === 'Escape') onCancel()
        }}
        placeholder={`Value in ${env}`}
        className="h-8 font-mono"
        aria-label={`Value in ${env}`}
      />
      {error ? <p className="text-xs text-danger">{error}</p> : null}
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={submit} disabled={!key.trim()}>
          Stage
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

function MobileSecretsList({
  mount,
  app,
  env,
  environments,
  onEnvChange,
  items,
  isPending,
  allRowsCount,
  detailKey,
  detailRow,
  onToggleDetail,
  onOpenFolder,
  onResetFilters,
  revealAll,
  revealedCells,
  onToggleReveal,
  capabilitiesByEnv,
  secretsByEnv,
  versionsByEnv,
  metadataByEnv,
  onStageValue,
  onDeleteKey,
  onViewHistory,
  onCloseDetail,
  invalidateEnv,
  draftOpen,
  existingKeys,
  scope,
  onDraftCancel,
  onDraftStage,
}: {
  mount: string
  app: string
  env: string
  environments: string[]
  onEnvChange: (env: string) => void
  items: DisplayItem[]
  isPending: boolean
  allRowsCount: number
  detailKey: string | null
  detailRow: SecretMatrixRow | undefined
  onToggleDetail: (key: string, focusEnv?: string) => void
  onOpenFolder: (path: string) => void
  onResetFilters: () => void
  revealAll: boolean
  revealedCells: Record<string, boolean>
  onToggleReveal: (env: string, key: string) => void
  capabilitiesByEnv: Record<string, EnvCapabilities>
  secretsByEnv: Record<string, Record<string, string>>
  versionsByEnv: Record<string, number>
  metadataByEnv: Record<string, KvMetadata | null | undefined>
  onStageValue: (env: string, key: string, value: string | null) => void
  onDeleteKey: (row: SecretMatrixRow) => void
  onViewHistory: (env: string, version?: number) => void
  onCloseDetail: () => void
  invalidateEnv: (env: string) => Promise<void> | void
  draftOpen: boolean
  existingKeys: Set<string>
  scope: string
  onDraftCancel: () => void
  onDraftStage: (scopedKey: string, value: string) => void
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <EnvSegmented value={env} onChange={onEnvChange} options={environments} />
        <span className="inline-flex shrink-0 items-center gap-0.5">
          <span className="text-xs text-fg-subtle tabular-nums">
            {isPending ? '…' : `${allRowsCount} ${allRowsCount === 1 ? 'key' : 'keys'}`}
          </span>
          {!isPending && allRowsCount > 0 ? <LegendPopover /> : null}
        </span>
      </div>

      {draftOpen ? (
        <MobileDraftRow
          env={env}
          existingKeys={existingKeys}
          scope={scope}
          onCancel={onDraftCancel}
          onStage={onDraftStage}
        />
      ) : null}

      <TableShell>
        {isPending ? (
          <div aria-busy="true" className="divide-y divide-hairline">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="space-y-2 px-3 py-3">
                <div className="h-3 w-40 animate-pulse rounded-sm bg-surface-hover" />
                <div className="h-3 w-56 animate-pulse rounded-sm bg-surface-hover" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-start gap-2 px-3 py-8">
            <p className="text-sm text-fg-muted">
              {allRowsCount === 0 ? 'No secrets yet.' : 'No keys match these filters.'}
            </p>
            {allRowsCount > 0 ? (
              <Button variant="secondary" size="sm" onClick={onResetFilters}>
                Reset filters
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="divide-y divide-hairline">
            {items.map((item) =>
              item.kind === 'folder' ? (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenFolder(item.fullPath)}
                  className="flex w-full cursor-pointer items-center gap-2 px-3 py-3 text-left transition-colors hover:bg-row-hover"
                >
                  <Folder className="size-4 shrink-0 text-fg-subtle" />
                  <span className="min-w-0 flex-1 font-mono text-sm break-all text-fg">
                    {item.name}
                  </span>
                  <span className="shrink-0 text-2xs text-fg-subtle tabular-nums">
                    {item.folderCount} {item.folderCount === 1 ? 'folder' : 'folders'} ·{' '}
                    {item.keyCount} {item.keyCount === 1 ? 'key' : 'keys'}
                  </span>
                </button>
              ) : (
                <MobileKeyRow
                  key={item.id}
                  row={item.row}
                  env={env}
                  caps={capabilitiesByEnv[env]}
                  revealed={revealedCells[`${env}:${item.row.key}`] ?? revealAll}
                  onToggleReveal={() => onToggleReveal(env, item.row.key)}
                  isOpen={detailKey === item.row.key}
                  onToggle={() => onToggleDetail(item.row.key, env)}
                  detail={
                    detailKey === item.row.key && detailRow ? (
                      <RowDetailPanel
                        mount={mount}
                        app={app}
                        row={detailRow}
                        environments={environments}
                        secretsByEnv={secretsByEnv}
                        versionsByEnv={versionsByEnv}
                        metadataByEnv={metadataByEnv}
                        capabilitiesByEnv={capabilitiesByEnv}
                        onStageValue={onStageValue}
                        onDeleteKey={onDeleteKey}
                        onViewHistory={onViewHistory}
                        onClose={onCloseDetail}
                        invalidateEnv={invalidateEnv}
                      />
                    ) : null
                  }
                />
              ),
            )}
          </div>
        )}
      </TableShell>
    </div>
  )
}

function MobileKeyRow({
  row,
  env,
  caps,
  revealed,
  onToggleReveal,
  isOpen,
  onToggle,
  detail,
}: {
  row: SecretMatrixRow
  env: string
  caps?: EnvCapabilities
  revealed: boolean
  onToggleReveal: () => void
  isOpen: boolean
  onToggle: () => void
  detail: React.ReactNode
}) {
  const cell = row.cells[env]
  const canRead = caps?.canRead ?? false
  // "Not set" on the value line already says what the missing dot would.
  const showMissingDot =
    row.diffStatus === 'missing' && !(canRead && !cell?.exists && !cell?.isDeleted)
  return (
    <div className="px-3 py-3">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full cursor-pointer items-start gap-1.5 text-left"
        aria-expanded={isOpen}
      >
        <span className="min-w-0 flex-1 font-mono text-sm break-all text-fg">{row.key}</span>
        {row.diffStatus === 'differs' ? (
          <span
            className="mt-1.5 inline-block size-1.5 shrink-0 rounded-full bg-warning"
            title="Values differ across environments"
            aria-label="Values differ across environments"
          />
        ) : showMissingDot ? (
          <span
            className="mt-1.5 inline-block size-1.5 shrink-0 rounded-full bg-danger"
            title="Missing in some environments"
            aria-label="Missing in some environments"
          />
        ) : null}
        {row.description || row.tags.length > 0 ? (
          <span
            className="mt-0.5 inline-flex shrink-0 text-fg-subtle"
            title={[row.description, row.tags.join(' · ')].filter(Boolean).join(' — ')}
            aria-label="Has description or tags"
          >
            <StickyNote className="size-3" />
          </span>
        ) : null}
      </button>
      <div className="mt-1.5 flex items-start gap-2">
        {!canRead ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle">
            <Lock className="size-3.5" /> No read access
          </span>
        ) : cell?.isDeleted ? (
          <span className="font-mono text-sm text-fg-subtle line-through">
            {cell.value ? MASK : 'removed'}
          </span>
        ) : !cell?.exists ? (
          <span className="text-xs text-fg-subtle">Not set</span>
        ) : row.valueType === 'boolean' ? (
          <span className="font-mono text-sm text-fg">{cell.effectiveValue}</span>
        ) : revealed ? (
          <span className="min-w-0 flex-1 font-mono text-sm break-all text-fg">
            {cell.effectiveValue}
          </span>
        ) : (
          <span className="min-w-0 flex-1 font-mono text-sm text-fg-subtle">{MASK}</span>
        )}
        {cell?.isDirty ? (
          <span
            className="inline-block size-1.5 shrink-0 self-center rounded-full bg-warning"
            title="Staged change"
            aria-label="Staged change"
          />
        ) : null}
        {canRead && cell?.exists && !cell.isDeleted && row.valueType !== 'boolean' ? (
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto size-5 shrink-0 self-start"
            aria-label={revealed ? `Mask ${row.key} in ${env}` : `Reveal ${row.key} in ${env}`}
            onClick={onToggleReveal}
          >
            {revealed ? <EyeOff /> : <Eye />}
          </Button>
        ) : null}
      </div>
      {detail ? <div className="-mx-3 mt-3">{detail}</div> : null}
    </div>
  )
}

function EnvHeaderCell({
  env,
  version,
  caps,
  stagedCount,
  draftOpen,
  onCopyEnv,
  onDownloadEnv,
  onViewHistory,
  onCompareWith,
  onRename,
  onDeleteEnv,
  allEnvs,
}: {
  env: string
  version: number
  caps?: EnvCapabilities
  stagedCount: number
  draftOpen: boolean
  onCopyEnv: () => void
  onDownloadEnv: () => void
  onViewHistory: () => void
  onCompareWith: (other: string) => void
  onRename: () => void
  onDeleteEnv: () => void
  allEnvs: string[]
}) {
  const canRead = caps?.canRead ?? false
  void draftOpen
  return (
    <div
      className={cn(
        'relative flex h-full min-w-0 items-center gap-1.5 border-t-2 border-r border-hairline px-3',
        envRuleClass(env),
      )}
    >
      {!canRead ? (
        <Lock className="size-3.5 shrink-0 text-fg-subtle" aria-label="No read access" />
      ) : stagedCount > 0 ? (
        <CircleDot className="size-3.5 shrink-0 text-warning" aria-label="Has staged edits" />
      ) : null}
      <span className="truncate text-sm font-medium text-fg">{env}</span>
      <span className="font-mono text-2xs text-fg-subtle tabular-nums">v{version}</span>
      <span className="ml-auto">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`${env} actions`}
                className="text-fg-subtle"
              />
            }
          >
            <ChevronDown />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            <DropdownMenuGroup>
              <DropdownMenuLabel>{env}</DropdownMenuLabel>
              <DropdownMenuItem onClick={onCopyEnv} disabled={!canRead}>
                <Copy /> Copy as .env
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onDownloadEnv} disabled={!canRead}>
                <Download /> Download .env
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onViewHistory}>
                <History /> View history
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Compare with…</DropdownMenuLabel>
              {allEnvs
                .filter((e) => e !== env)
                .map((other) => (
                  <DropdownMenuItem key={other} onClick={() => onCompareWith(other)}>
                    <span className={cn('size-1.5 rounded-full', envDotClass(other))} /> {other}
                  </DropdownMenuItem>
                ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={onRename}>Rename in Settings</DropdownMenuItem>
              <DropdownMenuItem destructive onClick={onDeleteEnv}>
                <Trash2 /> Delete environment
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
    </div>
  )
}

interface MatrixValueCellProps {
  row: SecretMatrixRow
  env: string
  cell: SecretCellState
  caps: EnvCapabilities
  isRevealed: boolean
  revealOnHover: boolean
  isEditing: boolean
  onToggleReveal: () => void
  onStartEdit: () => void
  onCancelEdit: () => void
  onStage: (value: string | null) => void
  onRevert: () => void
  onOpenDetail: () => void
}

function MatrixValueCell({
  row,
  env,
  cell,
  caps,
  isRevealed,
  revealOnHover,
  isEditing,
  onToggleReveal,
  onStartEdit,
  onCancelEdit,
  onStage,
  onRevert,
  onOpenDetail,
}: MatrixValueCellProps) {
  const [peek, setPeek] = useState(false)
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    if (cell.effectiveValue === undefined) return
    try {
      await navigator.clipboard.writeText(cell.effectiveValue)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
      toast.success(`Copied ${row.key} (${env})`)
    } catch {
      toast.error('Clipboard access denied')
    }
  }

  // Staged cells are signalled by the tint alone; a dot pinned to the far
  // right edge reads as detached from the value.
  const stagedTint = cell.isDirty ? 'bg-warning/10' : ''

  if (!caps.canRead) {
    return (
      <div
        className={cn(
          'relative flex h-full min-w-0 items-center gap-1.5 border-r border-hairline px-3 text-2xs text-fg-subtle',
          stagedTint,
        )}
      >
        <Lock className="size-3 shrink-0" /> <span className="truncate">No read access</span>
      </div>
    )
  }

  if (cell.isDeleted) {
    return (
      <div className="relative flex h-full min-w-0 items-center justify-between gap-2 border-r border-hairline bg-danger/10 px-3">
        <span className="min-w-0 truncate font-mono text-xs text-fg-subtle line-through">
          {cell.value ? MASK : 'removed'}
        </span>
        <Button variant="ghost" size="xs" onClick={onRevert}>
          <Undo2 /> Undo
        </Button>
      </div>
    )
  }

  if (!cell.exists && !isEditing) {
    return (
      <div
        className={cn(
          'group/cell relative flex h-full min-w-0 items-center gap-2 border-r border-hairline px-3',
          stagedTint,
        )}
      >
        <span className="text-sm text-fg-subtle">—</span>
        {caps.canWrite ? (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => (row.valueType === 'boolean' ? onStage('false') : onStartEdit())}
            className="opacity-0 transition-opacity group-hover/cell:opacity-100"
          >
            <Plus /> Set
          </Button>
        ) : null}
      </div>
    )
  }

  if (row.valueType === 'boolean' && !isEditing) {
    const isTrue = cell.effectiveValue?.trim().toLowerCase() === 'true'
    return (
      <div
        className={cn(
          'group/cell relative flex h-full min-w-0 items-center justify-between gap-2 border-r border-hairline px-3',
          stagedTint,
        )}
      >
        <span className="flex items-center gap-2">
          <Switch
            size="sm"
            checked={isTrue}
            disabled={!caps.canWrite}
            onCheckedChange={(c) => caps.canWrite && onStage(c ? 'true' : 'false')}
            aria-label={`Toggle ${row.key} in ${env}`}
          />
          <span className="font-mono text-sm text-fg">{isTrue ? 'true' : 'false'}</span>
        </span>
        <span className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover/cell:opacity-100 focus-within:opacity-100">
          {!caps.canWrite ? (
            <Lock className="size-3 text-fg-subtle" aria-label="Read-only" />
          ) : null}
          <Button variant="ghost" size="icon-sm" onClick={() => void copy()} title="Copy value">
            {copied ? <Check /> : <Copy />}
          </Button>
          {cell.isDirty ? (
            <Button variant="ghost" size="icon-sm" onClick={onRevert} title="Revert staged edit">
              <Undo2 />
            </Button>
          ) : null}
          {caps.canWrite ? (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => onStage(null)}
              title="Stage deletion"
              className="hover:text-danger"
            >
              <Trash2 />
            </Button>
          ) : null}
        </span>
      </div>
    )
  }

  if (isEditing) {
    return (
      <InlineEditor
        initialValue={cell.effectiveValue ?? ''}
        onCommit={(v) => {
          onStage(v)
          onCancelEdit()
        }}
        onCancel={onCancelEdit}
        onExpand={onOpenDetail}
      />
    )
  }

  const effective = cell.effectiveValue ?? ''
  const showPlain = isRevealed || (revealOnHover && peek)
  const isRich = row.valueType === 'json' || row.valueType === 'multiline'
  const openEditor = () => {
    if (!caps.canWrite) return
    if (isRich) onOpenDetail()
    else onStartEdit()
  }

  return (
    <div
      className={cn(
        'group/cell relative flex h-full min-w-0 items-center gap-1 border-r border-hairline px-3',
        stagedTint,
      )}
      onMouseEnter={() => revealOnHover && setPeek(true)}
      onMouseLeave={() => setPeek(false)}
    >
      <button
        type="button"
        onClick={openEditor}
        disabled={!caps.canWrite}
        title={
          caps.canWrite
            ? cell.inheritedFrom
              ? `Inherited from shared/${cell.inheritedFrom} — click to override locally`
              : cell.isOverridden
                ? 'Local override of shared key — click to edit'
                : isRich
                  ? 'Open detail editor'
                  : 'Edit inline'
            : 'Read-only environment'
        }
        className={cn(
          'min-w-0 flex-1 truncate text-left font-mono text-sm',
          showPlain ? (cell.inheritedFrom ? 'text-fg-muted italic' : 'text-fg') : 'text-fg-subtle',
          caps.canWrite ? 'cursor-text' : 'cursor-default',
          effective === '' && showPlain && 'text-fg-subtle',
        )}
      >
        {effective === '' ? '(empty)' : showPlain ? effective.replace(/\s+/g, ' ') : MASK}
      </button>
      {cell.isOverridden ? (
        <span
          className="shrink-0 font-mono text-2xs text-fg-subtle group-hover/cell:hidden"
          title="Locally overrides shared bundle"
        >
          override
        </span>
      ) : null}
      <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/cell:opacity-100 focus-within:opacity-100">
        {!caps.canWrite ? <Lock className="size-3 text-fg-subtle" aria-label="Read-only" /> : null}
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onToggleReveal}
          title={isRevealed ? 'Mask value' : 'Reveal value'}
        >
          {showPlain ? <EyeOff /> : <Eye />}
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={() => void copy()} title="Copy value">
          {copied ? <Check /> : <Copy />}
        </Button>
        {caps.canWrite ? (
          <Button variant="ghost" size="icon-sm" onClick={openEditor} title="Edit value">
            <Maximize2 className="rotate-90" />
          </Button>
        ) : null}
        {cell.isDirty ? (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onRevert}
            title="Revert staged edit"
            className="text-warning"
          >
            <Undo2 />
          </Button>
        ) : null}
        {caps.canWrite && !cell.inheritedFrom ? (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onStage(null)}
            title={
              cell.isOverridden ? 'Revert local override back to shared value' : 'Stage deletion'
            }
            className={cell.isOverridden ? 'text-fg-muted hover:text-fg' : 'hover:text-danger'}
          >
            {cell.isOverridden ? <Undo2 /> : <Trash2 />}
          </Button>
        ) : null}
      </span>
    </div>
  )
}

function InlineEditor({
  initialValue,
  onCommit,
  onCancel,
  onExpand,
}: {
  initialValue: string
  onCommit: (v: string) => void
  onCancel: () => void
  onExpand: () => void
}) {
  const [draft, setDraft] = useState(initialValue)
  const committedRef = useRef(false)
  const commit = () => {
    if (committedRef.current) return
    committedRef.current = true
    onCommit(draft)
  }
  return (
    <div className="flex h-full min-w-0 items-center gap-1 border-r border-hairline bg-surface px-1.5">
      <Input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.shiftKey) {
            e.preventDefault()
            committedRef.current = true
            onExpand()
          } else if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            committedRef.current = true
            onCancel()
          }
        }}
        className="h-7 min-w-0 flex-1 border-accent/50 bg-canvas px-2 font-mono text-xs"
        placeholder="Secret value…"
      />
      <Button
        variant="ghost"
        size="icon-sm"
        onMouseDown={(e) => e.preventDefault()}
        onClick={commit}
        title="Stage (Enter)"
        className="text-accent"
      >
        <Check />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          committedRef.current = true
          onCancel()
        }}
        title="Cancel (Esc)"
      >
        <X />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onExpand}
        title="Expand (Shift+Enter)"
      >
        <Maximize2 className="rotate-90" />
      </Button>
    </div>
  )
}

function DraftRow({
  initialValue,
  onConsumedInitial,
  envs,
  capabilitiesByEnv,
  existingKeys,
  scope,
  gridTemplate,
  onCancel,
  onStage,
}: {
  initialValue?: string
  onConsumedInitial?: () => void
  envs: string[]
  capabilitiesByEnv: Record<string, EnvCapabilities>
  existingKeys: Set<string>
  scope: string
  gridTemplate: string
  onCancel: () => void
  onStage: (key: string, values: Record<string, string>) => void
}) {
  const [key, setKey] = useState('')
  const [values, setValues] = useState<Record<string, string>>(() =>
    initialValue && envs[0] ? { [envs[0]]: initialValue } : {},
  )
  useEffect(() => {
    if (initialValue) onConsumedInitial?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [enabled, setEnabled] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(envs.map((e) => [e, true])),
  )
  const [error, setError] = useState<string | null>(null)

  const submit = () => {
    const trimmed = key.trim()
    const scopedKey = scope ? `${scope}/${trimmed}` : trimmed
    if (!trimmed) return setError('Enter a key name.')
    if (/\s/.test(trimmed)) return setError('Key names cannot contain spaces.')
    if (existingKeys.has(scopedKey)) return setError(`"${scopedKey}" already exists.`)
    const stagedValues: Record<string, string> = {}
    for (const env of envs) {
      if (!enabled[env]) continue
      if (capabilitiesByEnv[env] && !capabilitiesByEnv[env].canWrite) continue
      stagedValues[env] = values[env] ?? ''
    }
    if (Object.keys(stagedValues).length === 0)
      return setError('Enable at least one writable environment.')
    onStage(scopedKey, stagedValues)
  }

  return (
    <div className="border-b border-hairline bg-surface-elevated">
      <div className="grid h-12 items-center" style={{ gridTemplateColumns: gridTemplate }}>
        <span className="flex items-center justify-center text-2xs text-fg-subtle">new</span>
        <span className="sticky left-12 flex items-center gap-1.5 border-r border-hairline-strong bg-surface-elevated px-3">
          <Input
            autoFocus
            value={key}
            onChange={(e) => setKey(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit()
              if (e.key === 'Escape') onCancel()
            }}
            placeholder="KEY_NAME"
            className="h-7 font-mono text-xs"
            aria-label="New key name"
          />
          <Button size="sm" onClick={submit}>
            Stage
          </Button>
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Esc
          </Button>
        </span>
        {envs.map((env) => (
          <span
            key={env}
            className="flex min-w-0 items-center gap-1 border-r border-hairline px-2 last:border-r-0"
          >
            <Checkbox
              checked={Boolean(enabled[env])}
              onCheckedChange={(c) => setEnabled((p) => ({ ...p, [env]: Boolean(c) }))}
              aria-label={`Include ${env}`}
            />
            <Input
              value={values[env] ?? ''}
              disabled={!enabled[env]}
              onChange={(e) => setValues((p) => ({ ...p, [env]: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submit()
                if (e.key === 'Escape') onCancel()
              }}
              placeholder={`Value in ${env}`}
              className="h-7 min-w-0 flex-1 font-mono text-xs"
              aria-label={`Value in ${env}`}
            />
            <SecretGeneratorPopover
              align="end"
              triggerSize="icon-sm"
              onApply={(v) => setValues((p) => ({ ...p, [env]: v }))}
            />
          </span>
        ))}
      </div>
      {error ? <p className="px-3 pb-2 text-xs text-danger">{error}</p> : null}
    </div>
  )
}
