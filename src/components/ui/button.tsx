import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-all duration-150 outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-accent text-accent-fg shadow-sm hover:brightness-110 active:scale-[0.99]',
        secondary:
          'bg-surface-elevated text-fg border border-hairline hover:bg-surface-hover hover:border-hairline-strong',
        outline:
          'border border-hairline bg-transparent text-fg hover:bg-surface-elevated hover:border-hairline-strong',
        ghost: 'text-fg-muted hover:bg-surface-elevated hover:text-fg',
        destructive: 'bg-danger/15 text-danger border border-danger/35 hover:bg-danger/25',
        link: 'text-accent underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-3.5 py-2',
        sm: 'h-8 rounded-md px-2.5 text-xs',
        xs: 'h-6.5 rounded-md px-2 text-[11px]',
        lg: 'h-10 rounded-lg px-5 text-sm',
        icon: 'size-8.5 p-0',
        'icon-sm': 'size-7 p-0',
      },
    },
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
