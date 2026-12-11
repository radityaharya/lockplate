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
        'peer inline-flex shrink-0 cursor-pointer items-center rounded-full border border-hairline-strong bg-surface-hover p-0.5 transition-colors focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 data-[checked]:border-accent/50 data-[checked]:bg-accent/25',
        size === 'sm' ? 'h-4 w-7' : 'h-5 w-9',
        className,
      )}
      {...props}
    >
      <BaseSwitch.Thumb
        className={cn(
          'pointer-events-none block rounded-full bg-fg-muted transition-transform duration-150 data-[checked]:bg-accent',
          size === 'sm'
            ? 'size-2.5 translate-x-0 data-[checked]:translate-x-3'
            : 'size-3.5 translate-x-0 data-[checked]:translate-x-4',
        )}
      />
    </BaseSwitch.Root>
  )
}
