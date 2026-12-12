import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tabs } from '@/components/ui/tabs'
import {
  Page,
  PageHeader,
  PageTabsList,
  PageTabsPanel,
  PageTabsTrigger,
} from '@/components/layout/page'
import { CapabilitiesTab } from './capabilities-tab'
import { IdentitiesTab } from './identities-tab'
import { AuthMethodsTab, MountsTab } from './mounts-tabs'
import { PoliciesTab } from './policies-tab'
import { TokenTab } from './token-tab'

export type AccessTab = 'token' | 'policies' | 'capabilities' | 'identities' | 'auth' | 'mounts'

export interface AccessViewProps {
  activeTab: AccessTab
  selectedPolicy?: string
  onTabChange: (tab: AccessTab) => void
  onSelectPolicy: (policy?: string) => void
  onInspectPolicy?: (policy: string) => void
}

const TABS: Array<{ value: AccessTab; label: string }> = [
  { value: 'token', label: 'Token' },
  { value: 'policies', label: 'Policies' },
  { value: 'capabilities', label: 'Capabilities' },
  { value: 'identities', label: 'Identities' },
  { value: 'auth', label: 'Auth methods' },
  { value: 'mounts', label: 'Mounts' },
]

function isAccessTab(value: unknown): value is AccessTab {
  return TABS.some((tab) => tab.value === value)
}

export function AccessView({
  activeTab,
  selectedPolicy,
  onTabChange,
  onSelectPolicy,
  onInspectPolicy,
}: AccessViewProps) {
  const [policyCreateAction, setPolicyCreateAction] = useState<{
    disabled: boolean
    onCreate: () => void
  } | null>(null)

  return (
    <Page>
      <PageHeader
        title="Access control"
        actions={
          activeTab === 'policies' && policyCreateAction ? (
            <Button disabled={policyCreateAction.disabled} onClick={policyCreateAction.onCreate}>
              <Plus className="size-3.5" />
              New policy
            </Button>
          ) : undefined
        }
      />
      <Tabs
        value={activeTab}
        onValueChange={(next) => {
          if (isAccessTab(next)) onTabChange(next)
        }}
      >
        <PageTabsList className="overflow-x-auto">
          {TABS.map((tab) => (
            <PageTabsTrigger key={tab.value} value={tab.value} className="shrink-0">
              {tab.label}
            </PageTabsTrigger>
          ))}
        </PageTabsList>

        <PageTabsPanel value="token" keepMounted>
          <TokenTab
            onInspectPolicy={(policy) => {
              if (onInspectPolicy) onInspectPolicy(policy)
              else {
                onSelectPolicy(policy)
                onTabChange('policies')
              }
            }}
          />
        </PageTabsPanel>

        <PageTabsPanel value="policies" keepMounted>
          <PoliciesTab
            selectedPolicy={selectedPolicy}
            onSelectPolicy={onSelectPolicy}
            onRegisterCreateAction={setPolicyCreateAction}
            onTestCapabilities={() => onTabChange('capabilities')}
          />
        </PageTabsPanel>

        <PageTabsPanel value="capabilities" keepMounted>
          <CapabilitiesTab />
        </PageTabsPanel>

        <PageTabsPanel value="identities" keepMounted>
          <IdentitiesTab />
        </PageTabsPanel>

        <PageTabsPanel value="auth" keepMounted>
          <AuthMethodsTab />
        </PageTabsPanel>

        <PageTabsPanel value="mounts" keepMounted>
          <MountsTab />
        </PageTabsPanel>
      </Tabs>
    </Page>
  )
}
