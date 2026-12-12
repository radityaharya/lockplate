import { useMemo, useState } from 'react'
import { useDebouncedValue } from '@tanstack/react-pacer'
import { ArrowUp, ChevronRight, Folder, KeyRound, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { cn, normalizeMountPath, normalizeSubPath } from '@/lib/utils'
import { joinKvPath, parentKvPath } from './kv-browser-types'

export interface KvBreadcrumbProps {
  mount: string
  path: string
  secretPath: string
  onNavigate: (path: string) => void
}

export function KvBreadcrumb({ mount, path, secretPath, onNavigate }: KvBreadcrumbProps) {
  const cleanMount = normalizeMountPath(mount)
  const cleanPath = normalizeSubPath(path)
  const breadcrumbs = cleanPath
    ? cleanPath.split('/').map((label, index, segments) => ({
        label,
        path: segments.slice(0, index + 1).join('/'),
      }))
    : []
  const secretLeafName = secretPath.split('/').pop() || secretPath

  return (
    <nav aria-label="Path" className="mt-5 flex flex-wrap items-center gap-1 font-mono text-sm">
      <button
        type="button"
        onClick={() => onNavigate('')}
        className={cn(
          'cursor-pointer rounded-sm px-0 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
          cleanPath ? 'text-fg-muted hover:text-fg' : 'font-medium text-fg',
        )}
      >
        {cleanMount}
      </button>
      {breadcrumbs.map((crumb, idx) => {
        const isLast = idx === breadcrumbs.length - 1
        return (
          <span key={crumb.path} className="flex items-center gap-1">
            <ChevronRight className="size-3.5 text-fg-subtle" aria-hidden />
            <button
              type="button"
              onClick={() => onNavigate(crumb.path)}
              className={cn(
                'cursor-pointer rounded-sm px-1 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                isLast ? 'font-medium text-fg' : 'text-fg-muted hover:text-fg',
              )}
            >
              {crumb.label}
            </button>
          </span>
        )
      })}
      {secretPath && secretLeafName && secretPath !== cleanPath ? (
        <span className="flex items-center gap-1">
          <ChevronRight className="size-3.5 text-fg-subtle" aria-hidden />
          <span className="px-1 py-0.5 font-medium text-fg">{secretLeafName}</span>
        </span>
      ) : null}
    </nav>
  )
}

export interface KvTreePaneProps {
  path: string
  entries: string[]
  selectedSecret?: string
  secretPath: string
  isPending: boolean
  isError: boolean
  error: unknown
  onRefetch: () => void
  onNavigate: (path: string) => void
  onSelectSecret: (path: string) => void
}

export function KvTreePane({
  path,
  entries,
  selectedSecret,
  secretPath,
  isPending,
  isError,
  error,
  onRefetch,
  onNavigate,
  onSelectSecret,
}: KvTreePaneProps) {
  const cleanPath = normalizeSubPath(path)
  const [treeSearch, setTreeSearch] = useState('')
  const [debouncedTreeSearch] = useDebouncedValue(treeSearch, { wait: 150 })

  const { folders, leaves } = useMemo(() => {
    const needle = debouncedTreeSearch.trim().toLowerCase()
    const folderItems: string[] = []
    const leafItems: string[] = []
    for (const entry of entries) {
      if (entry.endsWith('/')) {
        const name = entry.slice(0, -1)
        if (!needle || name.toLowerCase().includes(needle)) {
          folderItems.push(name)
        }
      } else {
        if (!needle || entry.toLowerCase().includes(needle)) {
          leafItems.push(entry)
        }
      }
    }
    folderItems.sort((a, b) => a.localeCompare(b))
    leafItems.sort((a, b) => a.localeCompare(b))
    return { folders: folderItems, leaves: leafItems }
  }, [entries, debouncedTreeSearch])

  return (
    <aside className="min-w-0">
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-fg-subtle" />
        <Input
          value={treeSearch}
          onChange={(e) => setTreeSearch(e.target.value)}
          placeholder="Filter"
          aria-label="Filter folders and secrets"
          className="pl-8"
        />
      </div>

      <div className="overflow-hidden rounded-lg border border-hairline bg-row">
        <div className="max-h-[560px] overflow-y-auto">
          {cleanPath ? (
            <button
              type="button"
              onClick={() => onNavigate(parentKvPath(cleanPath))}
              className="flex h-9 w-full cursor-pointer items-center gap-2.5 px-3 text-left text-sm text-fg-muted outline-none hover:bg-row-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <ArrowUp className="size-4 shrink-0 text-fg-subtle" aria-hidden />
              <span className="font-mono">..</span>
            </button>
          ) : null}

          {isPending ? (
            <div aria-hidden>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex h-9 items-center px-3">
                  <Skeleton className="h-4 w-2/3" />
                </div>
              ))}
            </div>
          ) : isError ? (
            <div className="px-3 py-4">
              <p className="text-sm text-danger">
                {error instanceof Error ? error.message : 'Unable to list this path.'}
              </p>
              <Button size="sm" variant="secondary" className="mt-3" onClick={onRefetch}>
                Retry
              </Button>
            </div>
          ) : folders.length === 0 && leaves.length === 0 ? (
            <p className="px-3 py-8 text-sm text-fg-muted">
              {entries.length === 0 ? 'This folder is empty.' : 'No items match the filter.'}
            </p>
          ) : (
            <>
              {folders.map((folder) => (
                <button
                  key={`dir-${folder}`}
                  type="button"
                  onClick={() => onNavigate(joinKvPath(cleanPath, folder))}
                  className="flex h-9 w-full cursor-pointer items-center gap-2.5 px-3 text-left text-sm text-fg-muted outline-none hover:bg-row-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <Folder className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                  <span className="truncate font-mono">{folder}/</span>
                </button>
              ))}
              {leaves.map((leaf) => {
                const fullPath = joinKvPath(cleanPath, leaf)
                const isActive = secretPath === fullPath || selectedSecret === leaf
                return (
                  <button
                    key={`leaf-${leaf}`}
                    type="button"
                    onClick={() => onSelectSecret(fullPath)}
                    aria-current={isActive ? 'true' : undefined}
                    className={cn(
                      'flex h-9 w-full cursor-pointer items-center gap-2.5 px-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                      isActive
                        ? 'bg-surface-hover font-medium text-fg'
                        : 'text-fg-muted hover:bg-row-hover hover:text-fg',
                    )}
                  >
                    <KeyRound
                      className={cn('size-4 shrink-0', isActive ? 'text-fg' : 'text-fg-subtle')}
                      aria-hidden
                    />
                    <span className="truncate font-mono">{leaf}</span>
                  </button>
                )
              })}
            </>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-hairline px-3 py-2 text-2xs text-fg-subtle tabular-nums">
          <span>
            {folders.length} folder{folders.length === 1 ? '' : 's'}
          </span>
          <span>
            {leaves.length} secret{leaves.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>
    </aside>
  )
}
