import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

export const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium tracking-tight transition-colors whitespace-nowrap',
  {
    variants: {
      variant: {
        default: 'border-accent/30 bg-accent-soft text-accent',
        secondary: 'border-hairline bg-surface-elevated text-fg-muted',
        outline: 'border-hairline bg-transparent text-fg-muted',
        success: 'border-success/30 bg-success/15 text-success',
        warning: 'border-warning/35 bg-warning/15 text-warning',
        danger: 'border-danger/35 bg-danger/15 text-danger',
        info: 'border-info/35 bg-info/15 text-info',
      },
    },
    defaultVariants: {
      variant: 'secondary',
    },
  },
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}
