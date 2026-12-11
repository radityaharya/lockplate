import * as React from 'react'
import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export function Checkbox({ className, ...props }: React.ComponentProps<typeof BaseCheckbox.Root>) {
  return (
    <BaseCheckbox.Root
      className={cn(
        'flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-hairline-strong bg-surface transition-colors focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 data-[checked]:border-accent/60 data-[checked]:bg-accent/20 data-[checked]:text-accent',
        className,
      )}
      {...props}
    >
      <BaseCheckbox.Indicator className="flex items-center justify-center text-current">
        <Check className="size-3 stroke-[2.5]" />
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  )
}
