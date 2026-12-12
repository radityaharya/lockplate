import { useState } from 'react'
import { Check, ChevronDown, Copy, Download, FileCode2, FileJson, Terminal } from 'lucide-react'
import { toast } from 'sonner'
import { buttonVariants } from '@/components/ui/button'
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
import { serializeSecrets, type ExportFormat } from '@/lib/env-parser'
import { cn } from '@/lib/utils'

export interface EnvExportMenuProps {
  env: string
  secrets: Record<string, string>
  appName: string
  /** Optional inherited shared secrets merged underneath `secrets` when opted in. */
  sharedSecrets?: Record<string, string>
  /** Optional key descriptions emitted as `#` comments in `.env` / `shell` exports. */
  comments?: Record<string, string>
  triggerLabel?: string
  variant?: 'pill' | 'outline' | 'secondary' | 'ghost'
  size?: 'xs' | 'sm' | 'default'
}

const FORMAT_META: Record<
  ExportFormat,
  {
    label: string
    ext: string
    mime: string
  }
> = {
  dotenv: {
    label: '.env',
    ext: 'env',
    mime: 'text/plain;charset=utf-8',
  },
  json: {
    label: '.json',
    ext: 'json',
    mime: 'application/json;charset=utf-8',
  },
  shell: {
    label: 'shell export',
    ext: 'sh',
    mime: 'text/x-shellscript;charset=utf-8',
  },
}

function sanitizeFilenamePart(value: string, fallback: string): string {
  const cleaned = value
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return cleaned || fallback
}

export function EnvExportMenu({
  env,
  secrets,
  appName,
  sharedSecrets,
  comments,
  triggerLabel,
  variant = 'outline',
  size = 'sm',
}: EnvExportMenuProps) {
  const [recentAction, setRecentAction] = useState<string | null>(null)
  const [includeComments, setIncludeComments] = useState(false)
  const [includeShared, setIncludeShared] = useState(true)

  const hasShared = Boolean(sharedSecrets && Object.keys(sharedSecrets).length > 0)
  const hasComments = Boolean(comments && Object.values(comments).some((c) => c.trim().length > 0))
  const effectiveSecrets = hasShared && includeShared ? { ...sharedSecrets, ...secrets } : secrets
  const keyCount = Object.keys(effectiveSecrets).length

  async function handleCopy(format: ExportFormat) {
    try {
      const serialized = serializeSecrets(effectiveSecrets, format, {
        comments: includeComments ? comments : undefined,
      })
      await navigator.clipboard.writeText(serialized)
      setRecentAction(`copy:${format}`)
      toast.success(
        `Copied ${keyCount} key${keyCount === 1 ? '' : 's'} as ${FORMAT_META[format].label}`,
      )
      window.setTimeout(() => setRecentAction(null), 1600)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to copy to clipboard')
    }
  }

  function handleDownload(format: ExportFormat) {
    try {
      const serialized = serializeSecrets(effectiveSecrets, format, {
        comments: includeComments ? comments : undefined,
      })
      const meta = FORMAT_META[format]
      const safeApp = sanitizeFilenamePart(appName, 'secrets')
      const safeEnv = sanitizeFilenamePart(env, 'env')
      const filename =
        format === 'dotenv' ? `${safeApp}.${safeEnv}.env` : `${safeApp}.${safeEnv}.${meta.ext}`

      const blob = new Blob([`${serialized}\n`], { type: meta.mime })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)

      setRecentAction(`download:${format}`)
      toast.success(`Downloaded ${filename}`)
      window.setTimeout(() => setRecentAction(null), 1600)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to download secrets')
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(buttonVariants({ variant, size }), 'gap-1.5')}>
        {recentAction ? <Check className="size-3.5" /> : <Download className="size-3.5" />}
        <span>{triggerLabel ?? 'Export'}</span>
        <ChevronDown className="size-3" />
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-60">
        <div className="flex items-center justify-between px-2 py-1.5 text-2xs text-fg-muted">
          <span className="truncate font-mono text-fg">{env || 'secret'}</span>
          <span className="shrink-0 font-mono text-2xs text-fg-subtle tabular-nums">
            {keyCount} {keyCount === 1 ? 'key' : 'keys'}
          </span>
        </div>
        {hasShared || hasComments ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              {hasShared ? (
                <DropdownMenuCheckboxItem
                  checked={includeShared}
                  onCheckedChange={(checked) => setIncludeShared(Boolean(checked))}
                >
                  Include linked shared keys
                </DropdownMenuCheckboxItem>
              ) : null}
              {hasComments ? (
                <DropdownMenuCheckboxItem
                  checked={includeComments}
                  onCheckedChange={(checked) => setIncludeComments(Boolean(checked))}
                >
                  Include descriptions as # comments
                </DropdownMenuCheckboxItem>
              ) : null}
            </DropdownMenuGroup>
          </>
        ) : null}
        <DropdownMenuSeparator />

        <DropdownMenuGroup>
          <DropdownMenuLabel>Copy to Clipboard</DropdownMenuLabel>
          <DropdownMenuItem onClick={() => void handleCopy('dotenv')}>
            <Copy className="size-3.5" />
            <span className="flex-1">Copy as .env</span>
            <span className="font-mono text-2xs text-fg-subtle">KEY=val</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void handleCopy('json')}>
            <FileJson className="size-3.5" />
            <span className="flex-1">Copy as .json</span>
            <span className="font-mono text-2xs text-fg-subtle">{'{}'}</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void handleCopy('shell')}>
            <Terminal className="size-3.5" />
            <span className="flex-1">Copy as shell export</span>
            <span className="font-mono text-2xs text-fg-subtle">sh</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        <DropdownMenuGroup>
          <DropdownMenuLabel>Download File</DropdownMenuLabel>
          <DropdownMenuItem onClick={() => handleDownload('dotenv')}>
            <FileCode2 className="size-3.5" />
            <span className="flex-1">Download .env</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleDownload('json')}>
            <FileJson className="size-3.5" />
            <span className="flex-1">Download .json</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => handleDownload('shell')}>
            <Terminal className="size-3.5" />
            <span className="flex-1">Download shell export</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
