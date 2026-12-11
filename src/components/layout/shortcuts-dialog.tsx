import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'

const SHORTCUT_GROUPS = [
  {
    title: 'Global Navigation',
    items: [
      { keys: ['⌘/Ctrl', 'K'], label: 'Open Command Palette' },
      { keys: ['?'], label: 'Toggle Keyboard Shortcuts' },
      { keys: ['Esc'], label: 'Close Active Drawer or Modal' },
    ],
  },
  {
    title: 'Multi-Env Matrix',
    items: [
      { keys: ['/'], label: 'Focus Matrix Key Filter' },
      { keys: ['⌘/Ctrl', 'Shift', 'R'], label: 'Reveal / Mask All Secret Values' },
      { keys: ['⌘/Ctrl', 'N'], label: 'Add New Secret Key' },
      { keys: ['⌘/Ctrl', 'I'], label: 'Open .env / JSON Import Wizard' },
      { keys: ['⌘/Ctrl', 'S'], label: 'Review & Commit Staged Changes' },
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
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard Shortcuts</DialogTitle>
          <DialogDescription>
            Powered by TanStack Hotkeys with platform-aware modifier bindings.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2">
              <h4 className="text-[11px] font-semibold tracking-wider text-fg-subtle uppercase">
                {group.title}
              </h4>
              <div className="divide-y divide-hairline rounded-xl border border-hairline bg-canvas/50">
                {group.items.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between px-3 py-2 text-xs"
                  >
                    <span className="text-fg-muted">{item.label}</span>
                    <div className="flex items-center gap-1">
                      {item.keys.map((k) => (
                        <Kbd key={k}>{k}</Kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
