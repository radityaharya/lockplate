import type { Dispatch, SetStateAction } from 'react'
import {
  Layers,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Share2,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { PageHeader } from '@/components/layout/page'
import { EnvExportMenu } from '@/features/env-io/env-export-menu'
import type { AppUiMetadata } from '@/lib/openbao/metadata'
import type { KvMetadata } from '@/lib/openbao/schemas'
import type { MatrixSearch } from '@/lib/router-search'
import { cn } from '@/lib/utils'
import { mergeStagedChanges, type EnvCapabilities, type StagedChanges } from './matrix-builder'
import { ConnectPopover } from './connect-popover'
import { SharePopover } from './share-popover'
import { SharedLinksPopover } from './shared-links-popover'

export interface MatrixWorkspaceHeaderProps {
  mount: string
  app: string
  titleLabel: string
  isSharedWorkspace: boolean
  appMetadata: AppUiMetadata
  orderedEnvs: string[]
  linkedSharedBundles: string[]
  search: MatrixSearch
  metadataByEnv: Record<string, KvMetadata | null | undefined>
  capabilitiesByEnv: Record<string, EnvCapabilities>
  sharedSecretsByBundle: Record<string, Record<string, Record<string, string>>>
  secretsByEnv: Record<string, Record<string, string>>
  mergedSharedFlatByEnv: Record<string, Record<string, string>>
  keyDescriptions: Record<string, string>
  secretsFetching: boolean
  metadataFetching: boolean
  invalidateEnv: (env: string) => Promise<void>
  setStaged: Dispatch<SetStateAction<StagedChanges>>
  setImportOpen: (open: boolean) => void
  setAddEnvOpen: Dispatch<SetStateAction<boolean>>
  refreshAll: () => Promise<void>
  setDeleteAppOpen: Dispatch<SetStateAction<boolean>>
}

export function MatrixWorkspaceHeader({
  mount,
  app,
  titleLabel,
  isSharedWorkspace,
  appMetadata,
  orderedEnvs,
  linkedSharedBundles,
  search,
  metadataByEnv,
  capabilitiesByEnv,
  sharedSecretsByBundle,
  secretsByEnv,
  mergedSharedFlatByEnv,
  keyDescriptions,
  secretsFetching,
  metadataFetching,
  invalidateEnv,
  setStaged,
  setImportOpen,
  setAddEnvOpen,
  refreshAll,
  setDeleteAppOpen,
}: MatrixWorkspaceHeaderProps) {
  const descriptionLine = [
    appMetadata.description || null,
    appMetadata.owner ? `Owner ${appMetadata.owner}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  const primaryExportEnv =
    (search.env && orderedEnvs.includes(search.env) ? search.env : undefined) ??
    orderedEnvs.find((e) => capabilitiesByEnv[e]?.canRead) ??
    orderedEnvs[0] ??
    ''

  return (
    <PageHeader
      context={isSharedWorkspace ? `${mount} / shared /` : `${mount} /`}
      title={titleLabel}
      description={
        descriptionLine ? (
          <span style={{ hyphens: 'none' }}>
            {appMetadata.description}
            {appMetadata.description && appMetadata.owner ? ' · ' : ''}
            {appMetadata.owner ? (
              <>
                Owner <span className="whitespace-nowrap">{appMetadata.owner}</span>
              </>
            ) : null}
          </span>
        ) : undefined
      }
      actions={
        <>
          {!isSharedWorkspace ? (
            <Popover>
              <PopoverTrigger
                render={<Button variant="pill" size="sm" disabled={orderedEnvs.length === 0} />}
              >
                <Layers /> Shared
                {linkedSharedBundles.length > 0 ? (
                  <span className="font-mono text-2xs text-fg-muted tabular-nums">
                    {linkedSharedBundles.length}
                  </span>
                ) : null}
              </PopoverTrigger>
              <PopoverContent align="end" className="w-auto p-3.5">
                <SharedLinksPopover
                  mount={mount}
                  app={app}
                  environments={orderedEnvs}
                  appMetadata={appMetadata}
                  metadataByEnv={metadataByEnv}
                  capabilitiesByEnv={capabilitiesByEnv}
                  sharedSecretsByBundle={sharedSecretsByBundle}
                  onInvalidateEnv={invalidateEnv}
                  onStageSyncCopy={(incoming, bundle) => {
                    setStaged((prev) => mergeStagedChanges(prev, incoming, secretsByEnv))
                    toast.success(
                      `Staged materialized copies from shared/${bundle} — review & commit to apply`,
                    )
                  }}
                />
              </PopoverContent>
            </Popover>
          ) : null}
          <Popover>
            <PopoverTrigger
              render={<Button variant="pill" size="sm" disabled={orderedEnvs.length === 0} />}
            >
              <Terminal /> Connect
            </PopoverTrigger>
            <PopoverContent align="end" className="w-auto p-3.5">
              <ConnectPopover
                mount={mount}
                app={app}
                environments={orderedEnvs}
                defaultEnv={search.env}
                linkedShared={linkedSharedBundles}
              />
            </PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger
              render={<Button variant="pill" size="sm" disabled={orderedEnvs.length === 0} />}
            >
              <Share2 /> Share
            </PopoverTrigger>
            <PopoverContent align="end" className="w-auto p-3.5">
              <SharePopover
                mount={mount}
                app={app}
                environments={orderedEnvs}
                secretsByEnv={secretsByEnv}
              />
            </PopoverContent>
          </Popover>
          {primaryExportEnv ? (
            <EnvExportMenu
              env={primaryExportEnv}
              secrets={secretsByEnv[primaryExportEnv] ?? {}}
              sharedSecrets={mergedSharedFlatByEnv[primaryExportEnv]}
              comments={keyDescriptions}
              appName={titleLabel}
              variant="pill"
              size="sm"
            />
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={isSharedWorkspace ? 'Shared bundle actions' : 'Application actions'}
                />
              }
            >
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => setImportOpen(true)}>
                  <Upload /> Import .env…
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setAddEnvOpen(true)}>
                  <Plus /> Add environment…
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void refreshAll()}>
                  <RefreshCw
                    className={cn((secretsFetching || metadataFetching) && 'animate-spin')}
                  />{' '}
                  Refresh from OpenBao
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onClick={() => setDeleteAppOpen(true)}>
                <Trash2 /> {isSharedWorkspace ? 'Delete shared bundle…' : 'Delete application…'}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
    />
  )
}
