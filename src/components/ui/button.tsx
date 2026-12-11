import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

export const buttonVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md text-sm font-medium whitespace-nowrap transition-colors duration-150 outline-none select-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        /** Primary action. Accent text on a 10% tint — never a solid fill. One per view. */
        default:
          'border border-accent/40 bg-accent-soft text-accent hover:border-accent/60 hover:bg-accent/15 disabled:border-hairline disabled:bg-surface disabled:text-fg-subtle disabled:opacity-60',
        secondary:
          'border border-hairline bg-surface text-fg hover:border-hairline-strong hover:bg-surface-hover',
        outline: 'border border-hairline-strong bg-transparent text-fg hover:bg-surface-hover',
        ghost: 'text-fg-muted hover:bg-surface-hover hover:text-fg',
        destructive: 'border border-danger/40 bg-transparent text-danger hover:bg-danger/10',
        link: 'h-auto px-0 text-accent underline-offset-4 hover:underline',
        /** Page-header actions (Connect, Activity). */
        pill: 'rounded-full border border-hairline-strong bg-transparent text-fg hover:bg-surface-hover',
      },
      size: {
        default: 'h-8 px-3',
        sm: 'h-7 px-2.5 text-xs [&_svg]:size-3.5',
        xs: 'h-7 px-2.5 text-xs [&_svg]:size-3.5',
        lg: 'h-9 px-4',
        icon: 'size-8 p-0',
        'icon-sm': 'size-7 p-0 [&_svg]:size-3.5',
      },
    },
    compoundVariants: [{ variant: 'pill', size: 'default', class: 'px-3.5' }],
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return (
    <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  )
}
