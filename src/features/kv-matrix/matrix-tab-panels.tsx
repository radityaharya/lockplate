import type { Dispatch, SetStateAction } from 'react'
import { toast } from 'sonner'
import { EnvSegmented, PageTabsPanel } from '@/components/layout/page'
import { ComparePanel } from '@/features/diff-promote/promote-drawer'
import { VersionHistoryPanel } from '@/features/versions/history-panel'
import type { AppUiMetadata } from '@/lib/openbao/metadata'
import type { KvMetadata } from '@/lib/openbao/schemas'
import type { MatrixSearch, MatrixTab } from '@/lib/router-search'
import { ActivityPanel } from './activity-drawer'
import { InsightsPanel } from './health-scanner-drawer'
import {
  buildEnvSubPath,
  mergeStagedChanges,
  type EnvCapabilities,
  type SecretMatrixRow,
  type StagedChanges,
} from './matrix-builder'
import { SettingsTab } from './settings-tab'

export interface MatrixTabPanelsProps {
  mount: string
  app: string
  orderedEnvs: string[]
  secretsByEnv: Record<string, Record<string, string>>
  versionsByEnv: Record<string, number>
  capabilitiesByEnv: Record<string, EnvCapabilities>
  metadataByEnv: Record<string, KvMetadata | null | undefined>
  appMetadata: AppUiMetadata
  histEnv: string | undefined
  setHistEnv: (env: string | undefined) => void
  search: MatrixSearch
  onSearchChange: (updater: (prev: MatrixSearch) => MatrixSearch) => void
  isPending: boolean
  allRows: SecretMatrixRow[]
  setTab: (next: MatrixTab, extra?: Partial<MatrixSearch>) => void
  setSearchDraft: (value: string) => void
  setEditingCell: Dispatch<SetStateAction<{ key: string; env: string } | null>>
  setDetailKey: (key: string | null) => void
  setStaged: Dispatch<SetStateAction<StagedChanges>>
  onAppDeleted: () => void
  goHistory: (env: string, version?: number) => void
}

export function MatrixTabPanels({
  mount,
  app,
  orderedEnvs,
  secretsByEnv,
  versionsByEnv,
  capabilitiesByEnv,
  metadataByEnv,
  appMetadata,
  histEnv,
  setHistEnv,
  search,
  onSearchChange,
  isPending,
  allRows,
  setTab,
  setSearchDraft,
  setEditingCell,
  setDetailKey,
  setStaged,
  onAppDeleted,
  goHistory,
}: MatrixTabPanelsProps) {
  return (
    <>
      <PageTabsPanel value="compare">
        <ComparePanel
          mount={mount}
          app={app}
          environments={orderedEnvs}
          secretsByEnv={secretsByEnv}
          versionsByEnv={versionsByEnv}
          capabilitiesByEnv={capabilitiesByEnv}
          sourceEnv={search.from}
          targetEnv={search.to}
          onSourceTargetChange={(from, to) => onSearchChange((prev) => ({ ...prev, from, to }))}
          onStagePromote={(targetEnv, updates) => {
            setStaged((prev) => mergeStagedChanges(prev, { [targetEnv]: updates }, secretsByEnv))
            setTab('secrets')
            toast.success(`Staged ${Object.keys(updates).length} changes into ${targetEnv}`)
          }}
        />
      </PageTabsPanel>

      <PageTabsPanel value="history">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <EnvSegmented
              value={histEnv ?? orderedEnvs[0] ?? ''}
              onChange={(env) => {
                setHistEnv(env)
                onSearchChange((prev) => ({
                  ...prev,
                  histEnv: env,
                  vA: undefined,
                  vB: undefined,
                }))
              }}
              options={orderedEnvs}
            />
          </div>

          {(histEnv ?? orderedEnvs[0]) ? (
            <VersionHistoryPanel
              key={`${histEnv ?? orderedEnvs[0]}:${search.vA ?? ''}:${search.vB ?? ''}`}
              mount={mount}
              path={buildEnvSubPath(app, histEnv ?? orderedEnvs[0] ?? '')}
              envLabel={histEnv ?? orderedEnvs[0]}
              initialVersionA={search.vA}
              initialVersionB={search.vB}
            />
          ) : (
            <p className="text-sm text-fg-muted">No environments yet.</p>
          )}
        </div>
      </PageTabsPanel>

      <PageTabsPanel value="activity">
        <ActivityPanel
          environments={orderedEnvs}
          metadataByEnv={metadataByEnv}
          pending={isPending}
          onInspectVersion={goHistory}
        />
      </PageTabsPanel>

      <PageTabsPanel value="insights">
        <InsightsPanel
          environments={orderedEnvs}
          rows={allRows}
          pending={isPending}
          onSelectKey={(key, env) => {
            setTab('secrets', { q: key, diff: undefined, tag: undefined, path: undefined })
            setSearchDraft(key)
            const targetEnv =
              env ??
              orderedEnvs.find((e) => !allRows.find((r) => r.key === key)?.cells[e]?.exists) ??
              orderedEnvs[0]
            if (targetEnv) setEditingCell({ key, env: targetEnv })
            setDetailKey(key)
          }}
          onOpenCompare={(opts) =>
            setTab('compare', {
              from: opts?.defaultSourceEnv,
              to: opts?.defaultTargetEnv,
            })
          }
        />
      </PageTabsPanel>

      <PageTabsPanel value="settings">
        <SettingsTab
          mount={mount}
          app={app}
          environments={orderedEnvs}
          secretsByEnv={secretsByEnv}
          metadataByEnv={metadataByEnv}
          capabilitiesByEnv={capabilitiesByEnv}
          appMetadata={appMetadata}
          onAppDeleted={onAppDeleted}
        />
      </PageTabsPanel>
    </>
  )
}
