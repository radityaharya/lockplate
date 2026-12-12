import { Check, Copy, Eye, EyeOff, Plus, Trash2 } from 'lucide-react'
import { RowActions, Table, TableShell, Td, Th, THead, Tr } from '@/components/layout/page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { MASK, type EditableKvRow } from './kv-browser-types'

export interface KvSecretTableProps {
  editing: boolean
  rows: EditableKvRow[]
  globalRevealed: boolean
  revealedOverrides: Record<string, boolean>
  copiedRowId: string | null
  onToggleRowReveal: (id: string) => void
  onUpdateRow: (id: string, field: 'key' | 'value', value: string) => void
  onRemoveRow: (id: string) => void
  onAddRow: () => void
  onCopyRowValue: (row: EditableKvRow) => void
}

export function KvSecretTable({
  editing,
  rows,
  globalRevealed,
  revealedOverrides,
  copiedRowId,
  onToggleRowReveal,
  onUpdateRow,
  onRemoveRow,
  onAddRow,
  onCopyRowValue,
}: KvSecretTableProps) {
  return (
    <TableShell>
      <Table>
        <THead>
          <Tr>
            <Th className="w-64">Key</Th>
            <Th>Value</Th>
            <Th className="w-26" aria-label="" />
          </Tr>
        </THead>
        <tbody>
          {rows.length === 0 ? (
            <Tr>
              <Td colSpan={3} className="py-8 text-center text-sm text-fg-muted">
                No keys in this secret.
              </Td>
            </Tr>
          ) : (
            rows.map((row) => {
              const isRevealed = revealedOverrides[row.id] ?? globalRevealed
              const isMultiline = row.value.includes('\n')
              return (
                <Tr key={row.id} className={cn(editing && 'h-auto')}>
                  <Td className="max-w-64">
                    {editing ? (
                      <Input
                        value={row.key}
                        onChange={(e) => onUpdateRow(row.id, 'key', e.target.value)}
                        placeholder="KEY_NAME"
                        aria-label={`Key name for row ${row.key || ''}`}
                        className="h-8 font-mono"
                      />
                    ) : (
                      <span className="block truncate font-mono text-sm" title={row.key}>
                        {row.key}
                      </span>
                    )}
                  </Td>
                  <Td>
                    {editing ? (
                      isMultiline && !isRevealed ? (
                        <button
                          type="button"
                          onClick={() => onToggleRowReveal(row.id)}
                          className="flex h-8 w-full cursor-pointer items-center justify-between rounded-md border border-hairline bg-surface px-2.5 font-mono text-sm text-fg-subtle outline-none hover:border-hairline-strong focus-visible:ring-2 focus-visible:ring-accent/40"
                          title="Reveal multiline value before editing"
                        >
                          <span>{MASK}</span>
                          <span className="text-xs text-fg-muted">Reveal</span>
                        </button>
                      ) : isMultiline && isRevealed ? (
                        <Textarea
                          value={row.value}
                          onChange={(e) => onUpdateRow(row.id, 'value', e.target.value)}
                          rows={3}
                          aria-label={`Value for ${row.key}`}
                          className="font-mono"
                        />
                      ) : (
                        <Input
                          type={isRevealed ? 'text' : 'password'}
                          value={row.value}
                          onChange={(e) => onUpdateRow(row.id, 'value', e.target.value)}
                          placeholder="value"
                          aria-label={`Value for ${row.key}`}
                          className="h-8 font-mono"
                        />
                      )
                    ) : (
                      <span
                        className="block truncate font-mono text-sm"
                        title={isRevealed ? row.value : undefined}
                      >
                        {isRevealed ? (
                          row.value || <span className="text-fg-subtle">(empty)</span>
                        ) : (
                          <>
                            <span aria-hidden className="text-fg-subtle">
                              {MASK}
                            </span>
                            <span className="sr-only">Masked value</span>
                          </>
                        )}
                      </span>
                    )}
                  </Td>
                  <Td>
                    <RowActions>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        onClick={() => onToggleRowReveal(row.id)}
                        aria-label={isRevealed ? `Hide ${row.key}` : `Reveal ${row.key}`}
                        title={isRevealed ? 'Hide value' : 'Reveal value'}
                      >
                        {isRevealed ? (
                          <EyeOff className="size-3.5" />
                        ) : (
                          <Eye className="size-3.5" />
                        )}
                      </Button>
                      {editing ? (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          onClick={() => onRemoveRow(row.id)}
                          aria-label={`Remove ${row.key}`}
                          title="Remove key"
                          className="hover:text-danger"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      ) : (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          onClick={() => onCopyRowValue(row)}
                          aria-label={`Copy value of ${row.key}`}
                          title="Copy value"
                        >
                          {copiedRowId === row.id ? (
                            <Check className="size-3.5 text-success" />
                          ) : (
                            <Copy className="size-3.5" />
                          )}
                        </Button>
                      )}
                    </RowActions>
                  </Td>
                </Tr>
              )
            })
          )}
          {editing ? (
            <Tr>
              <Td colSpan={3} className="py-2">
                <Button size="sm" variant="ghost" className="-ml-2.5" onClick={onAddRow}>
                  <Plus className="size-3.5" />
                  Add key
                </Button>
              </Td>
            </Tr>
          ) : null}
        </tbody>
      </Table>
    </TableShell>
  )
}
