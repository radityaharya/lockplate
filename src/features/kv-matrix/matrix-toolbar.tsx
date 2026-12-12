import type { Dispatch, RefObject, SetStateAction } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  MoreHorizontal,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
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
import { EnvLabel } from '@/components/layout/page'
import type { MatrixSearch } from '@/lib/router-search'
import type { SecretMatrixRow } from './matrix-builder'
import { LegendPopover } from './bulk-bar'
import { generateCryptoSecret } from './secret-generator-popover'

export interface SecretsToolbarProps {
  orderedEnvs: string[]
  visibleEnvs: string[]
  hiddenEnvs: Record<string, boolean>
  setHiddenEnvs: Dispatch<SetStateAction<Record<string, boolean>>>
  allRows: SecretMatrixRow[]
  isPending: boolean
  search: MatrixSearch
  onSearchChange: (updater: (prev: MatrixSearch) => MatrixSearch) => void
  searchInputRef: RefObject<HTMLInputElement | null>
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
  draftOpen: boolean
  setDraftOpen: Dispatch<SetStateAction<boolean>>
  setDraftGenerated: (v: string | null) => void
  setAddEnvOpen: Dispatch<SetStateAction<boolean>>
  onOpenImport: () => void
  searchValue: string
  onSearchValueChange: (v: string) => void
  clearFilters: () => void
  hasFilters: boolean
}

export function SecretsToolbar({
  orderedEnvs,
  visibleEnvs,
  hiddenEnvs,
  setHiddenEnvs,
  allRows,
  isPending,
  search,
  onSearchChange,
  searchInputRef,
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
  draftOpen,
  setDraftOpen,
  setDraftGenerated,
  setAddEnvOpen,
  onOpenImport,
  searchValue,
  onSearchValueChange,
  clearFilters,
  hasFilters,
}: SecretsToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-56 flex-1 sm:max-w-sm">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
        <input
          ref={searchInputRef}
          value={searchValue}
          onChange={(e) => onSearchValueChange(e.target.value)}
          placeholder="Search keys or values"
          className="flex h-8 w-full rounded-md border border-hairline bg-surface pr-8 pl-8 text-sm text-fg transition-colors placeholder:text-fg-subtle hover:border-hairline-strong focus-visible:border-accent/50 focus-visible:ring-2 focus-visible:ring-accent/20 focus-visible:outline-none"
          aria-label="Search keys or values"
        />
        {searchValue ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => onSearchValueChange('')}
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
  )
}
