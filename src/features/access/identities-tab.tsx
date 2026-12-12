import { Fragment, useState } from 'react'
import { keepPreviousData, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Plus, User, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  EmptyState,
  PropertyList,
  Section,
  Table,
  TableShell,
  Td,
  Th,
  THead,
  Tr,
} from '@/components/layout/page'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import { baoQueries, baoQueryKeys } from '@/lib/openbao/queries'
import {
  DeniedState,
  ErrorState,
  TableSkeleton,
  errorMessage,
  hasWriteCap,
  isDenied,
} from './access-primitives'

export function IdentitiesTab() {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const entitiesQuery = useQuery({
    ...baoQueries.identityEntities(client),
    placeholderData: keepPreviousData,
  })
  const groupsQuery = useQuery({
    ...baoQueries.identityGroups(client),
    placeholderData: keepPreviousData,
  })

  const entities = entitiesQuery.data ?? []
  const entityDetails = useQueries({
    queries: entities.map((entity) => baoQueries.identityEntity(client, entity.id)),
  })

  const [expandedEntity, setExpandedEntity] = useState<string | null>(null)
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null)
  const [creatingGroup, setCreatingGroup] = useState(false)
  const [groupName, setGroupName] = useState('')
  const [groupError, setGroupError] = useState<string | null>(null)
  const [creatingGroupSubmit, setCreatingGroupSubmit] = useState(false)
  const groups = groupsQuery.data ?? []
  const groupDetailQuery = useQuery({
    ...baoQueries.identityGroup(client, expandedGroup ?? ''),
    enabled: Boolean(expandedGroup),
  })

  const groupCapsQuery = useQuery({
    ...baoQueries.capabilities(client, ['identity/group']),
    placeholderData: keepPreviousData,
  })
  const canCreateGroup = hasWriteCap(groupCapsQuery.data?.['identity/group'])

  const showEntityPolicies =
    entityDetails.some((q) => q.isPending) ||
    entityDetails.some((q) => (q.data?.policies.length ?? 0) > 0)
  const showEntityStatus =
    entityDetails.some((q) => q.isPending) || entityDetails.some((q) => q.data?.disabled)
  const entityColSpan = 1 + (showEntityPolicies ? 1 : 0) + 1 + (showEntityStatus ? 1 : 0)

  const showGroupType = groups.some((group) => Boolean(group.type))
  const showGroupAlias = groups.some((group) => Boolean(group.aliasName))
  const showGroupMembers = groups.some(
    (group) => group.memberEntityIds.length + group.memberGroupIds.length > 0,
  )
  const groupColSpan =
    1 + (showGroupType ? 1 : 0) + (showGroupAlias ? 1 : 0) + (showGroupMembers ? 1 : 0)

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault()
    const name = groupName.trim()
    if (!name || creatingGroupSubmit) return
    setCreatingGroupSubmit(true)
    setGroupError(null)
    try {
      await client.createIdentityGroup(name)
      toast.success(`Created group ${name}`)
      setCreatingGroup(false)
      setGroupName('')
      await queryClient.invalidateQueries({ queryKey: baoQueryKeys.identityGroups() })
    } catch (err) {
      setGroupError(errorMessage(err, 'Failed to create group'))
    } finally {
      setCreatingGroupSubmit(false)
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <Section
        title={
          <>
            Entities{' '}
            {!entitiesQuery.isPending && entitiesQuery.isSuccess ? (
              <span className="text-fg-subtle">({entities.length})</span>
            ) : null}
          </>
        }
      >
        {entitiesQuery.isPending ? (
          <TableSkeleton />
        ) : entitiesQuery.isError && isDenied(entitiesQuery.error) ? (
          <DeniedState
            title="No permission to list entities"
            description={
              <>
                This token cannot list <span className="font-mono">identity/entity/id</span>.
              </>
            }
          />
        ) : entitiesQuery.isError ? (
          <ErrorState
            message={errorMessage(entitiesQuery.error, 'Failed to load entities')}
            onRetry={() => void entitiesQuery.refetch()}
          />
        ) : entities.length === 0 ? (
          <EmptyState
            icon={<User />}
            title="No entities"
            description="Identity entities returned by identity/entity will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <TableShell>
              <Table>
                <THead>
                  <Tr>
                    <Th>Entity</Th>
                    {showEntityPolicies ? <Th>Policies</Th> : null}
                    <Th className="w-24">Aliases</Th>
                    {showEntityStatus ? <Th className="w-28">Status</Th> : null}
                  </Tr>
                </THead>
                <tbody>
                  {entities.map((entity, i) => {
                    const detail = entityDetails[i]?.data
                    const expanded = expandedEntity === entity.id
                    return (
                      <Fragment key={entity.id}>
                        <Tr
                          interactive
                          onClick={() => setExpandedEntity(expanded ? null : entity.id)}
                        >
                          <Td>
                            <span className="flex min-w-0 items-center gap-1.5">
                              {expanded ? (
                                <ChevronDown className="size-4 shrink-0 text-fg-subtle" />
                              ) : (
                                <ChevronRight className="size-4 shrink-0 text-fg-subtle" />
                              )}
                              <span className="truncate font-mono">{entity.name}</span>
                            </span>
                          </Td>
                          {showEntityPolicies ? (
                            <Td className="font-mono text-fg-muted">
                              {detail ? (
                                detail.policies.length > 0 ? (
                                  detail.policies.join(', ')
                                ) : (
                                  '—'
                                )
                              ) : (
                                <Skeleton className="h-3.5 w-16" />
                              )}
                            </Td>
                          ) : null}
                          <Td className="font-mono tabular-nums">{entity.aliases.length}</Td>
                          {showEntityStatus ? (
                            <Td>
                              {detail?.disabled ? (
                                <Badge variant="danger">disabled</Badge>
                              ) : detail ? (
                                <span className="text-fg-subtle">—</span>
                              ) : (
                                <Skeleton className="h-3.5 w-10" />
                              )}
                            </Td>
                          ) : null}
                        </Tr>
                        {expanded && detail ? (
                          <Tr key={`${entity.id}-detail`}>
                            <Td colSpan={entityColSpan} className="py-3">
                              <div className="flex flex-col gap-2">
                                <p
                                  className="truncate font-mono text-xs text-fg-subtle"
                                  title={detail.id}
                                >
                                  {detail.id}
                                </p>
                                {detail.aliases.length > 0 ? (
                                  <ul className="flex flex-col gap-1">
                                    {detail.aliases.map((alias) => (
                                      <li
                                        key={alias.id || alias.name}
                                        className="truncate font-mono text-sm text-fg-muted"
                                      >
                                        {alias.name}
                                        {alias.mountPath ? (
                                          <span className="text-fg-subtle">
                                            {' '}
                                            · {alias.mountPath}
                                          </span>
                                        ) : null}
                                      </li>
                                    ))}
                                  </ul>
                                ) : (
                                  <p className="text-sm text-fg-subtle">No aliases.</p>
                                )}
                                {Object.keys(detail.metadata).length > 0 ? (
                                  <p className="truncate text-sm text-fg-muted">
                                    {Object.entries(detail.metadata)
                                      .map(([k, v]) => `${k}=${v}`)
                                      .join(' · ')}
                                  </p>
                                ) : null}
                              </div>
                            </Td>
                          </Tr>
                        ) : null}
                      </Fragment>
                    )
                  })}
                </tbody>
              </Table>
            </TableShell>
          </div>
        )}
      </Section>

      <Section
        title={
          <>
            Groups{' '}
            {!groupsQuery.isPending && groupsQuery.isSuccess ? (
              <span className="text-fg-subtle">({groups.length})</span>
            ) : null}
          </>
        }
        actions={
          canCreateGroup && !creatingGroup ? (
            <Button size="sm" onClick={() => setCreatingGroup(true)}>
              <Plus className="size-3.5" />
              New group
            </Button>
          ) : undefined
        }
      >
        {creatingGroup ? (
          <form onSubmit={(e) => void handleCreateGroup(e)} className="max-w-md space-y-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-group-name">Group name</Label>
              <Input
                id="new-group-name"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="payments-maintainers"
                className="font-mono"
                autoFocus
              />
            </div>
            {groupError ? (
              <p className="text-sm text-danger" role="alert">
                {groupError}
              </p>
            ) : null}
            <div className="flex gap-2">
              <Button type="submit" disabled={!groupName.trim() || creatingGroupSubmit}>
                {creatingGroupSubmit ? 'Creating…' : 'Create group'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={creatingGroupSubmit}
                onClick={() => {
                  setCreatingGroup(false)
                  setGroupName('')
                  setGroupError(null)
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : groupsQuery.isPending ? (
          <TableSkeleton rows={3} />
        ) : groupsQuery.isError && isDenied(groupsQuery.error) ? (
          <DeniedState
            title="No permission to list groups"
            description={
              <>
                This token cannot list <span className="font-mono">identity/group/id</span>.
              </>
            }
          />
        ) : groupsQuery.isError ? (
          <ErrorState
            message={errorMessage(groupsQuery.error, 'Failed to load groups')}
            onRetry={() => void groupsQuery.refetch()}
          />
        ) : groups.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title="No groups"
            description="Groups bundle entities so they share policies."
          />
        ) : (
          <div className="overflow-x-auto">
            <TableShell>
              <Table>
                <THead>
                  <Tr>
                    <Th>Group</Th>
                    {showGroupType ? <Th>Type</Th> : null}
                    {showGroupAlias ? <Th>Alias</Th> : null}
                    {showGroupMembers ? <Th>Members</Th> : null}
                  </Tr>
                </THead>
                <tbody>
                  {groups.map((group) => {
                    const expanded = expandedGroup === group.id
                    const members =
                      group.memberEntityIds.length + group.memberGroupIds.length > 0
                        ? `${group.memberEntityIds.length} entities · ${group.memberGroupIds.length} groups`
                        : '—'
                    return (
                      <Fragment key={group.id}>
                        <Tr
                          interactive
                          onClick={() => setExpandedGroup(expanded ? null : group.id)}
                        >
                          <Td>
                            <span className="flex min-w-0 items-center gap-1.5">
                              {expanded ? (
                                <ChevronDown className="size-4 shrink-0 text-fg-subtle" />
                              ) : (
                                <ChevronRight className="size-4 shrink-0 text-fg-subtle" />
                              )}
                              <span className="truncate font-mono">{group.name}</span>
                            </span>
                          </Td>
                          {showGroupType ? (
                            <Td className="text-fg-muted">{group.type || '—'}</Td>
                          ) : null}
                          {showGroupAlias ? (
                            <Td className="font-mono text-fg-muted">{group.aliasName || '—'}</Td>
                          ) : null}
                          {showGroupMembers ? <Td className="text-fg-muted">{members}</Td> : null}
                        </Tr>
                        {expanded ? (
                          <Tr key={`${group.id}-detail`}>
                            <Td colSpan={groupColSpan} className="py-3">
                              {groupDetailQuery.isPending ? (
                                <Skeleton className="h-16 w-full" />
                              ) : groupDetailQuery.isError ? (
                                <p className="text-sm text-danger">
                                  {errorMessage(groupDetailQuery.error, 'Failed to load group')}
                                </p>
                              ) : groupDetailQuery.data ? (
                                <PropertyList
                                  columns={3}
                                  items={[
                                    {
                                      label: 'Policies',
                                      mono: true,
                                      value: groupDetailQuery.data.policies.join(', ') || '—',
                                    },
                                    {
                                      label: 'Member entities',
                                      mono: true,
                                      value: String(groupDetailQuery.data.memberEntityIds.length),
                                    },
                                    {
                                      label: 'Member groups',
                                      mono: true,
                                      value: String(groupDetailQuery.data.memberGroupIds.length),
                                    },
                                  ]}
                                />
                              ) : null}
                            </Td>
                          </Tr>
                        ) : null}
                      </Fragment>
                    )
                  })}
                </tbody>
              </Table>
            </TableShell>
          </div>
        )}
      </Section>
    </div>
  )
}
