import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { useVirtualizer } from '@tanstack/react-virtual'
import type { ExportFormat } from '@/lib/env-parser'
import type { MatrixSearch, MatrixTab } from '@/lib/router-search'
import type { KvMetadata } from '@/lib/openbao/schemas'
import type {
  EnvCapabilities,
  SecretCellState,
  SecretMatrixRow,
  StagedChanges,
} from './matrix-builder'

export type { MatrixTab }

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

export const MASK = '•'.repeat(12)

export const TABS: Array<{ value: MatrixTab; label: string }> = [
  { value: 'secrets', label: 'Secrets' },
  { value: 'compare', label: 'Compare' },
  { value: 'history', label: 'History' },
  { value: 'activity', label: 'Activity' },
  { value: 'insights', label: 'Insights' },
  { value: 'settings', label: 'Settings' },
]

/** Capability fallback used when an environment has not resolved capabilities yet. */
export const NO_CAPABILITIES: EnvCapabilities = {
  canRead: false,
  canWrite: false,
  canWriteMeta: false,
  canDelete: false,
}

export function downloadText(filename: string, content: string, mime: string) {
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

export type DisplayItem =
  | {
      kind: 'folder'
      id: string
      name: string
      fullPath: string
      keyCount: number
      folderCount: number
    }
  | { kind: 'key'; id: string; row: SecretMatrixRow }

export interface MatrixValueCellProps {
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

export interface EnvHeaderCellProps {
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
}

export interface DraftRowProps {
  initialValue?: string
  onConsumedInitial?: () => void
  envs: string[]
  capabilitiesByEnv: Record<string, EnvCapabilities>
  existingKeys: Set<string>
  scope: string
  gridTemplate: string
  onCancel: () => void
  onStage: (key: string, values: Record<string, string>) => void
}

export interface SecretsTabProps {
  mount: string
  app: string
  orderedEnvs: string[]
  visibleEnvs: string[]
  hiddenEnvs: Record<string, boolean>
  setHiddenEnvs: Dispatch<SetStateAction<Record<string, boolean>>>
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
  setSortDesc: Dispatch<SetStateAction<boolean>>
  allTags: string[]
  stagedOnly: boolean
  setStagedOnly: Dispatch<SetStateAction<boolean>>
  matchValues: boolean
  setMatchValues: Dispatch<SetStateAction<boolean>>
  revealAll: boolean
  setRevealAll: (v: boolean) => void
  revealOnHover: boolean
  setRevealOnHover: Dispatch<SetStateAction<boolean>>
  revealedCells: Record<string, boolean>
  setRevealedCells: Dispatch<SetStateAction<Record<string, boolean>>>
  editingCell: { key: string; env: string } | null
  setEditingCell: Dispatch<SetStateAction<{ key: string; env: string } | null>>
  detailKey: string | null
  setDetailKey: (k: string | null) => void
  detailFocusEnv: string | undefined
  setDetailFocusEnv: (e: string | undefined) => void
  draftOpen: boolean
  setDraftOpen: Dispatch<SetStateAction<boolean>>
  draftGenerated: string | null
  setDraftGenerated: (v: string | null) => void
  addEnvOpen: boolean
  setAddEnvOpen: Dispatch<SetStateAction<boolean>>
  selectedKeys: Record<string, boolean>
  setSelectedKeys: Dispatch<SetStateAction<Record<string, boolean>>>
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
  searchInputRef: RefObject<HTMLInputElement | null>
  scrollRef: RefObject<HTMLDivElement | null>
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
  setStaged: Dispatch<SetStateAction<StagedChanges>>
  staged: StagedChanges
  searchValue: string
  onSearchValueChange: (v: string) => void
}
