import { useState } from 'react'
import { Check, Copy, Eye, EyeOff } from 'lucide-react'
import { toast } from 'sonner'
import { cn, copyToClipboard } from '@/lib/utils'
import { Button } from './button'

export interface CodeBlockProps {
  value: string
  label?: string
  masked?: boolean
  className?: string
  maxHeightClass?: string
}

export function CodeBlock(props: CodeBlockProps) {
  return <CodeBlockInner key={`${props.masked ? 'm' : 'p'}:${props.value}`} {...props} />
}

function CodeBlockInner({
  value,
  label,
  masked = false,
  className,
  maxHeightClass = 'max-h-72',
}: CodeBlockProps) {
  const [revealed, setRevealed] = useState(!masked)
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    const ok = await copyToClipboard(value)
    if (!ok) {
      toast.error('Clipboard access denied by browser')
      return
    }
    setCopied(true)
    toast.success(label ? `Copied ${label}` : 'Copied to clipboard')
    window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <div className={cn('overflow-hidden rounded-lg border border-hairline bg-canvas', className)}>
      <div className="flex items-center justify-between border-b border-hairline bg-surface-elevated/60 px-3 py-1.5">
        <span className="font-mono text-[11px] text-fg-muted">{label ?? 'output'}</span>
        <div className="flex items-center gap-1">
          {masked ? (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => setRevealed((prev) => !prev)}
              aria-label={revealed ? 'Hide content' : 'Reveal content'}
            >
              {revealed ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              <span>{revealed ? 'Hide' : 'Reveal'}</span>
            </Button>
          ) : null}
          <Button size="xs" variant="ghost" onClick={handleCopy}>
            {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </Button>
        </div>
      </div>
      <pre
        className={cn(
          'overflow-auto p-3 font-mono text-xs leading-relaxed text-fg whitespace-pre-wrap break-all',
          maxHeightClass,
        )}
      >
        {revealed ? value : '••••••••••••••••••••••••••••••••••••••••••••'}
      </pre>
    </div>
  )
}
