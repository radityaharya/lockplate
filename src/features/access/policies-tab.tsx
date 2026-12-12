import { useEffect, useMemo, useState } from 'react'
import { keepPreviousData, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { ScrollText, SearchX } from 'lucide-react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { EmptyState, Table, TableShell, Th, THead, Tr } from '@/components/layout/page'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import {
  DeniedState,
  ErrorState,
  FILTER_MIN_ROWS,
  FilterInput,
  PROTECTED_POLICIES,
  TableSkeleton,
  errorMessage,
  hasDeleteCap,
  hasWriteCap,
  isDenied,
} from './access-primitives'
import { PolicyCreateForm } from './policy-create-form'
import { PolicyRowFragment } from './policy-row'

const CREATE_PROBE_PATH = 'sys/policies/acl/new-policy'

function countPolicyRules(hcl: string): number {
  return hcl.split('\n').filter((line) => /^\s*path\s+"/.test(line)).length
}

export function PoliciesTab({
  selectedPolicy,
  onSelectPolicy,
  onRegisterCreateAction,
  onTestCapabilities,
}: {
  selectedPolicy?: string
  onSelectPolicy: (policy?: string) => void
  /** Registers the page-header "New policy" action (lives in AccessView's PageHeader). */
  onRegisterCreateAction?: (action: { disabled: boolean; onCreate: () => void } | null) => void
  onTestCapabilities: () => void
}) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const [filter, setFilter] = useState('')
  const [creating, setCreating] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  const policiesQuery = useQuery({
    ...baoQueries.policies(client),
    placeholderData: keepPreviousData,
  })

  const policies = useMemo(() => {
    const list = policiesQuery.data ?? []
    return [...list].sort((a, b) => {
      if (a === 'root') return -1
      if (b === 'root') return 1
      if (a === 'default') return -1
      if (b === 'default') return 1
      return a.localeCompare(b)
    })
  }, [policiesQuery.data])

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return policies
    return policies.filter((name) => name.toLowerCase().includes(q))
  }, [policies, filter])

  const detailQueries = useQueries({
    queries: policies.map((name) => ({
      ...baoQueries.policy(client, name),
      enabled: name !== 'root',
    })),
  })

  const ruleCounts = useMemo(() => {
    const map = new Map<string, number | null>()
    policies.forEach((name, i) => {
      if (name === 'root') {
        map.set(name, null)
        return
      }
      const hcl = detailQueries[i]?.data?.policy
      map.set(name, typeof hcl === 'string' ? countPolicyRules(hcl) : null)
    })
    return map
  }, [policies, detailQueries])

  const capPaths = useMemo(
    () => [...policies.map((name) => `sys/policies/acl/${name}`), CREATE_PROBE_PATH],
    [policies],
  )
  const capsQuery = useQuery({
    ...baoQueries.capabilities(client, capPaths),
    enabled: policies.length > 0,
    placeholderData: keepPreviousData,
  })
  const capsFor = (name: string) => capsQuery.data?.[`sys/policies/acl/${name}`]
  const canCreate = hasWriteCap(capsQuery.data?.[CREATE_PROBE_PATH])

  async function handleDelete() {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await client.deletePolicy(deleteTarget)
      toast.success(`Deleted policy ${deleteTarget}`)
      await queryClient.invalidateQueries({ queryKey: baoQueryKeys.policies() })
      queryClient.removeQueries({ queryKey: baoQueryKeys.policy(deleteTarget) })
      if (selectedPolicy === deleteTarget) onSelectPolicy(undefined)
      setDeleteTarget(null)
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to delete policy'))
    } finally {
      setDeleting(false)
    }
  }

  const showFilter = policies.length >= FILTER_MIN_ROWS

  useEffect(() => {
    onRegisterCreateAction?.({
      disabled: !canCreate || creating,
      onCreate: () => setCreating(true),
    })
  }, [canCreate, creating, onRegisterCreateAction])

  if (policiesQuery.isPending) {
    return <TableSkeleton />
  }

  if (policiesQuery.isError && isDenied(policiesQuery.error)) {
    return (
      <DeniedState
        title="No permission to list policies"
        description={
          <>
            This token cannot list <span className="font-mono">sys/policies/acl</span>. Check what
            this token can do on that path.
          </>
        }
        action={
          <Button variant="secondary" size="sm" onClick={onTestCapabilities}>
            Check capabilities
          </Button>
        }
      />
    )
  }

  if (policiesQuery.isError) {
    return (
      <ErrorState
        message={errorMessage(policiesQuery.error, 'Failed to load policies')}
        onRetry={() => void policiesQuery.refetch()}
      />
    )
  }

  return (
    <div className="flex flex-col gap-3">
      {showFilter ? (
        <FilterInput
          value={filter}
          onChange={setFilter}
          placeholder="Filter policies"
          label="Filter policies"
        />
      ) : null}

      {creating ? (
        <PolicyCreateForm
          onCancel={() => setCreating(false)}
          onCreated={async (name) => {
            setCreating(false)
            await queryClient.invalidateQueries({ queryKey: baoQueryKeys.policies() })
            onSelectPolicy(name)
          }}
        />
      ) : null}

      {policies.length === 0 ? (
        <EmptyState
          icon={<ScrollText />}
          title="No policies"
          description="Policies returned by sys/policies/acl will appear here."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<SearchX />}
          title="No matching policies"
          description={`Nothing matches “${filter.trim()}”.`}
        />
      ) : (
        <div className="overflow-x-auto">
          <TableShell>
            <Table>
              <THead>
                <Tr>
                  <Th>Policy</Th>
                  <Th className="w-36">Paths</Th>
                  <Th className="w-24" aria-label="Row actions" />
                </Tr>
              </THead>
              <tbody>
                {filtered.map((name) => {
                  const detail = detailQueries[policies.indexOf(name)]
                  const expanded = selectedPolicy === name
                  const rules = ruleCounts.get(name)
                  const protectedPolicy = PROTECTED_POLICIES.has(name)
                  return (
                    <PolicyRowFragment
                      key={name}
                      name={name}
                      expanded={expanded}
                      rules={rules}
                      protectedPolicy={protectedPolicy}
                      canEdit={hasWriteCap(capsFor(name))}
                      canDelete={!protectedPolicy && hasDeleteCap(capsFor(name))}
                      detailPolicy={detail?.data?.policy}
                      detailPending={Boolean(detail?.isPending)}
                      detailError={detail?.error ?? null}
                      capsLoaded={!capsQuery.isPending}
                      onToggle={() => onSelectPolicy(expanded ? undefined : name)}
                      onDelete={() => setDeleteTarget(name)}
                    />
                  )
                })}
              </tbody>
            </Table>
          </TableShell>
        </div>
      )}

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete policy?</AlertDialogTitle>
            <AlertDialogDescription>
              Permanently delete <span className="font-mono text-fg">{deleteTarget}</span>. Tokens
              using it lose the access it grants. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void handleDelete()} disabled={deleting}>
              {deleting ? 'Deleting…' : 'Delete policy'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
