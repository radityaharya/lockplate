import { useState } from 'react'
import { CircleHelp, Copy, Download, StickyNote, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import type { EnvCapabilities, SecretMatrixRow } from './matrix-builder'

/** Legend lives behind a "?" popover beside the key count, not as an always-on row. */
export function LegendPopover() {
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

export function BulkBar({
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
