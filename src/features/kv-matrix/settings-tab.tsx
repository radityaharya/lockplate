import { envDotClass, RowActions } from '@/components/layout/page'
import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Trash2, X } from 'lucide-react'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useOpenBaoClient } from '@/features/auth/auth-store'
import type { AppUiMetadata } from '@/lib/openbao/metadata'
import { baoQueryKeys } from '@/lib/openbao/queries'
import type { KvMetadata } from '@/lib/openbao/schemas'
import { cn } from '@/lib/utils'
import type { EnvCapabilities } from './matrix-builder'
import { buildEnvSubPath } from './matrix-builder'
import { readEnvOrder, saveAppUiMetadata, saveEnvOrder } from './metadata-panel'

export interface SettingsTabProps {
  mount: string
  app: string
  environments: readonly string[]
  secretsByEnv: Record<string, Record<string, string>>
  metadataByEnv: Record<string, KvMetadata | null | undefined>
  capabilitiesByEnv: Record<string, EnvCapabilities>
  appMetadata: AppUiMetadata
  onAppDeleted: () => void
}

function SectionRow({
  label,
  description,
  children,
}: {
  label: React.ReactNode
  description?: string
  children: React.ReactNode
}) {
  return (
    <div className="grid gap-2 border-b border-hairline py-5 sm:grid-cols-[240px_1fr] sm:gap-6">
      <div>
        <p className="text-sm font-medium text-fg">{label}</p>
        {description ? <p className="mt-0.5 text-xs text-fg-muted">{description}</p> : null}
      </div>
      <div className="min-w-0 space-y-3">{children}</div>
    </div>
  )
}

export function SettingsTab({
  mount,
  app,
  environments,
  secretsByEnv,
  metadataByEnv,
  capabilitiesByEnv,
  appMetadata,
  onAppDeleted,
}: SettingsTabProps) {
  const client = useOpenBaoClient()
  const queryClient = useQueryClient()
  const [description, setDescription] = useState(appMetadata.description)
  const [owner, setOwner] = useState(appMetadata.owner)
  const [tags, setTags] = useState<string[]>(appMetadata.tags)
  const [tagDraft, setTagDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [order, setOrder] = useState<string[]>(() => readEnvOrder(environments, metadataByEnv))
  const [renames, setRenames] = useState<Record<string, string | undefined>>({})
  const closeRename = (env: string) =>
    setRenames((p) => {
      const next = { ...p }
      delete next[env]
      return next
    })
  const [deleteEnv, setDeleteEnv] = useState<string | null>(null)
  const [deleteApp, setDeleteApp] = useState(false)
  const [busyEnv, setBusyEnv] = useState<string | null>(null)

  const ctx = useMemo(
    () => ({
      client,
      mount,
      app,
      environments,
      metadataByEnv,
      capabilitiesByEnv,
      invalidate: async (env: string) => {
        await queryClient.invalidateQueries({
          queryKey: baoQueryKeys.kvMetadata(mount, buildEnvSubPath(app, env)),
        })
      },
    }),
    [client, mount, app, environments, metadataByEnv, capabilitiesByEnv, queryClient],
  )

  const canWriteMeta = environments.some((e) => capabilitiesByEnv[e]?.canWriteMeta)
  const generalDirty = description !== appMetadata.description || owner !== appMetadata.owner
  const tagsDirty =
    tags.length !== appMetadata.tags.length || tags.some((t, i) => t !== appMetadata.tags[i])

  const isDirty = generalDirty || tagsDirty

  const saveChanges = async () => {
    setSaving(true)
    try {
      const n = await saveAppUiMetadata(ctx, {
        owner,
        description,
        tags,
        shared: appMetadata.shared,
      })
      toast.success(n > 0 ? 'Saved changes' : 'No writable environment metadata')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  const move = (env: string, dir: -1 | 1) => {
    setOrder((prev) => {
      const idx = prev.indexOf(env)
      const next = [...prev]
      const swap = idx + dir
      if (idx < 0 || swap < 0 || swap >= next.length) return prev
      const a = next[idx]
      const b = next[swap]
      if (a === undefined || b === undefined) return prev
      next[idx] = b
      next[swap] = a
      void saveEnvOrder(ctx, next)
      return next
    })
  }

  const renameEnv = async (env: string) => {
    const next = (renames[env] ?? '').trim()
    if (!next || next === env) return
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(next)) {
      toast.error('Use letters, numbers, ., _ or -.')
      return
    }
    if (environments.some((e) => e.toLowerCase() === next.toLowerCase())) {
      toast.error('An environment with that name already exists.')
      return
    }
    setBusyEnv(env)
    try {
      await client.writeKvSecret({
        mount,
        path: buildEnvSubPath(app, next),
        data: secretsByEnv[env] ?? {},
        cas: 0,
      })
      const meta = metadataByEnv[env]
      if (meta?.custom_metadata) {
        await client.updateKvMetadata({
          mount,
          path: buildEnvSubPath(app, next),
          customMetadata: meta.custom_metadata,
        })
      }
      await client.deleteKvMetadata(mount, buildEnvSubPath(app, env))
      await queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(mount, app) })
      toast.success(`Renamed ${env} to ${next}`)
      closeRename(env)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Rename failed')
    } finally {
      setBusyEnv(null)
    }
  }

  const removeEnv = async (env: string) => {
    setBusyEnv(env)
    try {
      await client.deleteKvMetadata(mount, buildEnvSubPath(app, env))
      await queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(mount, app) })
      toast.success(`Deleted ${env}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed')
    } finally {
      setBusyEnv(null)
      setDeleteEnv(null)
    }
  }

  const removeApp = async () => {
    try {
      for (const env of environments) {
        await client.deleteKvMetadata(mount, buildEnvSubPath(app, env))
      }
      await queryClient.invalidateQueries({ queryKey: baoQueryKeys.kvList(mount, app) })
      toast.success(`Deleted ${app}`)
      setDeleteApp(false)
      onAppDeleted()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed')
    }
  }

  const addTag = (raw: string) => {
    const parts = raw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
    if (parts.length === 0) return
    setTags((prev) => [...new Set([...prev, ...parts])].slice(0, 16))
    setTagDraft('')
  }

  const orderedEnvs = [
    ...order.filter((e) => environments.includes(e)),
    ...environments.filter((e) => !order.includes(e)),
  ]

  return (
    <div className="max-w-3xl">
      <SectionRow label="General" description="Shown at the top of this application.">
        <div className="space-y-1.5">
          <Label htmlFor="settings-name">Name</Label>
          <Input id="settings-name" value={app} readOnly className="font-mono" />
          <p className="text-xs text-fg-subtle">
            Path {mount}/{app} cannot be renamed here.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="settings-owner">Owner</Label>
          <Input
            id="settings-owner"
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
            disabled={!canWriteMeta}
            placeholder="payments-platform"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="settings-desc">Description</Label>
          <Input
            id="settings-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={!canWriteMeta}
            placeholder="What this service does…"
          />
        </div>
      </SectionRow>

      <SectionRow label="Tags" description="Stored in KV custom_metadata.">
        <div className="flex gap-1.5">
          <Input
            value={tagDraft}
            onChange={(e) => setTagDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault()
                addTag(tagDraft)
              }
            }}
            placeholder="Add tag, Enter"
            disabled={!canWriteMeta}
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => addTag(tagDraft)}
            disabled={!canWriteMeta || !tagDraft.trim()}
          >
            Add
          </Button>
        </div>
        {tags.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded bg-surface-elevated px-1.5 py-0.5 text-xs text-fg"
              >
                {tag}
                {canWriteMeta ? (
                  <button
                    type="button"
                    aria-label={`Remove ${tag}`}
                    onClick={() => setTags((prev) => prev.filter((t) => t !== tag))}
                    className="cursor-pointer text-fg-subtle hover:text-fg"
                  >
                    <X className="size-3" />
                  </button>
                ) : null}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-xs text-fg-subtle">No tags yet.</p>
        )}
      </SectionRow>

      <SectionRow label="Environments" description="Order controls column order in Secrets.">
        <div className="divide-y divide-hairline rounded-md border border-hairline">
          {orderedEnvs.map((env, idx) => (
            <div key={env} className="group/row flex flex-wrap items-center gap-2 px-3 py-2">
              <span className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Move ${env} up`}
                  disabled={idx === 0}
                  onClick={() => move(env, -1)}
                >
                  <ArrowUp />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Move ${env} down`}
                  disabled={idx === orderedEnvs.length - 1}
                  onClick={() => move(env, 1)}
                >
                  <ArrowDown />
                </Button>
              </span>
              <span className={cn('size-1.5 rounded-full', envDotClass(env))} />
              <span className="font-mono text-sm">{env}</span>
              <span className="text-xs text-fg-subtle tabular-nums">
                {Object.keys(secretsByEnv[env] ?? {}).length} keys
              </span>
              <div className="ml-auto flex items-center gap-1.5">
                {renames[env] !== undefined ? (
                  <>
                    <Input
                      value={renames[env]}
                      onChange={(e) => setRenames((p) => ({ ...p, [env]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void renameEnv(env)
                        if (e.key === 'Escape') closeRename(env)
                      }}
                      className="h-7 w-36 font-mono text-xs"
                      aria-label={`New name for ${env}`}
                      autoFocus
                    />
                    {renames[env]?.trim() && renames[env]?.trim() !== env ? (
                      <Button
                        size="sm"
                        disabled={busyEnv === env}
                        onClick={() => void renameEnv(env)}
                      >
                        Save
                      </Button>
                    ) : null}
                    <Button variant="ghost" size="sm" onClick={() => closeRename(env)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <RowActions className="gap-1.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setRenames((p) => ({ ...p, [env]: env }))}
                    >
                      Rename
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="hover:bg-danger/10 hover:text-danger"
                      aria-label={`Delete ${env}`}
                      title={`Delete ${env}`}
                      onClick={() => setDeleteEnv(env)}
                    >
                      <Trash2 />
                    </Button>
                  </RowActions>
                )}
              </div>
            </div>
          ))}
        </div>
        {environments.length === 0 ? (
          <p className="text-xs text-fg-subtle">No environments yet.</p>
        ) : null}
      </SectionRow>

      <SectionRow label={<span className="text-danger">Danger zone</span>}>
        <p className="max-w-lg text-xs text-fg-muted">
          Deletes every environment under {mount}/{app}, including all secret data and versions.
          This cannot be undone.
        </p>
        <div>
          <Button variant="destructive" size="sm" onClick={() => setDeleteApp(true)}>
            Delete application
          </Button>
        </div>
      </SectionRow>

      {isDirty ? (
        <div className="pointer-events-none sticky bottom-4 z-40 mt-6 flex justify-end">
          <div className="pointer-events-auto flex items-center gap-3 rounded-lg border border-hairline-strong bg-surface-elevated py-2 pr-2 pl-3 shadow-float">
            <span className="text-xs text-fg-muted">Unsaved changes</span>
            <Button size="sm" onClick={() => void saveChanges()} disabled={saving || !canWriteMeta}>
              {saving ? 'Saving…' : 'Save changes'}
            </Button>
          </div>
        </div>
      ) : null}

      <AlertDialog open={deleteEnv !== null} onOpenChange={(o) => !o && setDeleteEnv(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteEnv}?</AlertDialogTitle>
            <AlertDialogDescription>
              Removes {mount}/{app}/{deleteEnv} and all its versions. Other environments are not
              affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setDeleteEnv(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteEnv && void removeEnv(deleteEnv)}
              disabled={busyEnv !== null}
            >
              Delete environment
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteApp} onOpenChange={setDeleteApp}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {app}?</AlertDialogTitle>
            <AlertDialogDescription>
              Deletes all {environments.length} environments under {mount}/{app}. This cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setDeleteApp(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void removeApp()}>
              Delete application
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
