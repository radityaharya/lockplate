import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'

const SHORTCUT_GROUPS = [
  {
    title: 'Global',
    items: [
      { keys: ['⌘K'], label: 'Command palette' },
      { keys: ['⌘B'], label: 'Toggle sidebar' },
      { keys: ['?'], label: 'Keyboard shortcuts' },
      { keys: ['Esc'], label: 'Close' },
    ],
  },
  {
    title: 'Navigation',
    items: [
      { keys: ['↑', '↓'], label: 'Move in lists' },
      { keys: ['Enter'], label: 'Open selected' },
    ],
  },
  {
    title: 'Secrets table',
    items: [
      { keys: ['/'], label: 'Filter keys' },
      { keys: ['⌘⇧R'], label: 'Reveal all values' },
      { keys: ['⌘N'], label: 'New secret' },
      { keys: ['⌘S'], label: 'Commit changes' },
      { keys: ['⌘I'], label: 'Import .env' },
      { keys: ['Enter'], label: 'Edit cell' },
      { keys: ['Esc'], label: 'Cancel edit' },
    ],
  },
]

export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader className="mb-5">
          <DialogTitle>Keyboard shortcuts</DialogTitle>
        </DialogHeader>
        <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="flex flex-col gap-1">
              <h3 className="pb-1 text-sm font-medium text-fg">{group.title}</h3>
              {group.items.map((item) => (
                <div
                  key={item.label}
                  className="flex h-8 items-center justify-between gap-4 border-b border-hairline last:border-b-0"
                >
                  <span className="text-sm text-fg-muted">{item.label}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    {item.keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
