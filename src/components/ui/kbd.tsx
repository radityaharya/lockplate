import * as React from 'react'
import { cn } from '@/lib/utils'

export function Kbd({ className, ...props }: React.HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded border border-hairline-strong bg-surface-elevated px-1.5 font-mono text-[10px] font-medium text-fg-muted shadow-[inset_0_-1px_0_rgba(0,0,0,0.25)]',
        className,
      )}
      {...props}
    />
  )
}
