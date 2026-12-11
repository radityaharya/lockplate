import * as React from 'react'
import { Switch as BaseSwitch } from '@base-ui/react/switch'
import { cn } from '@/lib/utils'

export interface SwitchProps extends React.ComponentProps<typeof BaseSwitch.Root> {
  size?: 'sm' | 'default'
}

export function Switch({ className, size = 'default', ...props }: SwitchProps) {
  return (
    <BaseSwitch.Root
      className={cn(
        'peer inline-flex shrink-0 cursor-pointer items-center rounded-full border border-hairline-strong bg-surface-elevated p-0.5 transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 data-[checked]:border-accent/60 data-[checked]:bg-accent',
        size === 'sm' ? 'h-4.5 w-8' : 'h-5.5 w-9.5',
        className,
      )}
      {...props}
    >
      <BaseSwitch.Thumb
        className={cn(
          'pointer-events-none block rounded-full bg-fg shadow-xs transition-transform data-[checked]:bg-accent-fg',
          size === 'sm'
            ? 'size-3 translate-x-0 data-[checked]:translate-x-3.5'
            : 'size-4 translate-x-0 data-[checked]:translate-x-4',
        )}
      />
    </BaseSwitch.Root>
  )
}
