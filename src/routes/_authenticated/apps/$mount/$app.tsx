import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { PromoteDrawer } from '@/features/diff-promote/promote-drawer'
import { EnvImportDialog } from '@/features/env-io/env-import-dialog'
import {
  KvMatrixWorkspace,
  mergeStagedChanges,
  type EnvCapabilities,
  type StagedChanges,
} from '@/features/kv-matrix'
import { VersionsDrawer } from '@/features/versions/versions-drawer'
import { matrixSearchSchema } from '@/lib/router-search'

export const Route = createFileRoute('/_authenticated/apps/$mount/$app')({
  validateSearch: matrixSearchSchema,
  component: AppMatrixPage,
})

function AppMatrixPage() {
  const { mount, app } = Route.useParams()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  const [versionsState, setVersionsState] = useState<{
    open: boolean
    env: string
    path: string
  }>({ open: false, env: '', path: '' })

  const [promoteState, setPromoteState] = useState<{
    open: boolean
    environments: string[]
    secretsByEnv: Record<string, Record<string, string>>
    versionsByEnv: Record<string, number>
    capabilitiesByEnv: Record<string, EnvCapabilities>
    defaultSourceEnv?: string
    defaultTargetEnv?: string
  }>({
    open: false,
    environments: [],
    secretsByEnv: {},
    versionsByEnv: {},
    capabilitiesByEnv: {},
  })

  const [importState, setImportState] = useState<{
    open: boolean
    environments: string[]
    secretsByEnv: Record<string, Record<string, string>>
    versionsByEnv: Record<string, number>
    capabilitiesByEnv: Record<string, EnvCapabilities>
    defaultEnv?: string
  }>({
    open: false,
    environments: [],
    secretsByEnv: {},
    versionsByEnv: {},
    capabilitiesByEnv: {},
  })

  const [externalStaged, setExternalStaged] = useState<StagedChanges | undefined>(undefined)

  return (
    <>
      <KvMatrixWorkspace
        mount={mount}
        app={app}
        search={search}
        onSearchChange={(updater) => {
          void navigate({
            search: (prev) => updater(prev),
            replace: true,
          })
        }}
        onOpenVersions={({ env, path }) => {
          setVersionsState({ open: true, env, path })
        }}
        onOpenPromote={(opts) => {
          setPromoteState({
            open: true,
            environments: opts.environments,
            secretsByEnv: opts.secretsByEnv,
            versionsByEnv: opts.versionsByEnv,
            capabilitiesByEnv: opts.capabilitiesByEnv,
            defaultSourceEnv: opts.defaultSourceEnv,
            defaultTargetEnv: opts.defaultTargetEnv,
          })
        }}
        onOpenImport={(opts) => {
          setImportState({
            open: true,
            environments: opts.environments,
            secretsByEnv: opts.secretsByEnv,
            versionsByEnv: opts.versionsByEnv,
            capabilitiesByEnv: opts.capabilitiesByEnv,
            defaultEnv: opts.defaultEnv,
          })
        }}
        externalStaged={externalStaged}
        onConsumeExternalStaged={() => setExternalStaged(undefined)}
      />

      <VersionsDrawer
        open={versionsState.open}
        onOpenChange={(open) => setVersionsState((prev) => ({ ...prev, open }))}
        mount={mount}
        path={versionsState.path}
        envLabel={versionsState.env}
        initialVersionA={search.vA}
        initialVersionB={search.vB}
      />

      <PromoteDrawer
        open={promoteState.open}
        onOpenChange={(open) => setPromoteState((prev) => ({ ...prev, open }))}
        mount={mount}
        app={app}
        environments={promoteState.environments}
        secretsByEnv={promoteState.secretsByEnv}
        versionsByEnv={promoteState.versionsByEnv}
        capabilitiesByEnv={promoteState.capabilitiesByEnv}
        defaultSourceEnv={promoteState.defaultSourceEnv}
        defaultTargetEnv={promoteState.defaultTargetEnv}
        onStagePromote={(targetEnv, updates) => {
          setExternalStaged((prev) =>
            mergeStagedChanges(prev ?? {}, { [targetEnv]: updates }, promoteState.secretsByEnv),
          )
        }}
      />

      <EnvImportDialog
        open={importState.open}
        onOpenChange={(open) => setImportState((prev) => ({ ...prev, open }))}
        mount={mount}
        app={app}
        environments={importState.environments}
        secretsByEnv={importState.secretsByEnv}
        versionsByEnv={importState.versionsByEnv}
        capabilitiesByEnv={importState.capabilitiesByEnv}
        defaultEnv={importState.defaultEnv}
      />
    </>
  )
}
