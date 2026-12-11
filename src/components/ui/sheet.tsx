import * as React from 'react'
import { Dialog as BaseDialog } from '@base-ui/react/dialog'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

export const Sheet = BaseDialog.Root
export const SheetTrigger = BaseDialog.Trigger
export const SheetClose = BaseDialog.Close

export function SheetContent({
  className,
  children,
  side = 'right',
  ...props
}: React.ComponentProps<typeof BaseDialog.Popup> & { side?: 'right' | 'left' }) {
  return (
    <BaseDialog.Portal>
      <BaseDialog.Backdrop className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs" />
      <BaseDialog.Viewport className="fixed inset-0 z-50 flex">
        <BaseDialog.Popup
          className={cn(
            'relative flex h-full w-full max-w-2xl flex-col border-hairline-strong bg-surface text-fg shadow-2xl outline-none',
            side === 'right' ? 'ml-auto border-l' : 'mr-auto border-r',
            className,
          )}
          {...props}
        >
          {children}
          <BaseDialog.Close
            aria-label="Close drawer"
            className="absolute top-4 right-4 rounded-lg p-1.5 text-fg-muted transition-colors hover:bg-surface-elevated hover:text-fg cursor-pointer"
          >
            <X className="size-4" />
          </BaseDialog.Close>
        </BaseDialog.Popup>
      </BaseDialog.Viewport>
    </BaseDialog.Portal>
  )
}

export function SheetHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('flex flex-col gap-1 border-b border-hairline px-6 py-4 pr-12', className)}
      {...props}
    />
  )
}

export function SheetTitle({ className, ...props }: React.ComponentProps<typeof BaseDialog.Title>) {
  return (
    <BaseDialog.Title
      className={cn('text-base font-semibold tracking-tight text-fg', className)}
      {...props}
    />
  )
}

export function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof BaseDialog.Description>) {
  return <BaseDialog.Description className={cn('text-xs text-fg-muted', className)} {...props} />
}

export function SheetBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex-1 overflow-y-auto px-6 py-5', className)} {...props} />
}
