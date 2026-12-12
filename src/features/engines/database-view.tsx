import {
  Page,
  PageHeader,
  PageTabsList,
  PageTabsPanel,
  PageTabsTrigger,
} from '@/components/layout/page'
import { Tabs } from '@/components/ui/tabs'
import { normalizeMountPath } from '@/lib/utils'
import { CredentialsTab } from './database/credentials-tab'
import { RolesTab } from './database/roles-tab'

export type DatabaseTab = 'roles' | 'credentials'

export interface DatabaseViewProps {
  mount: string
  activeTab: DatabaseTab
  selectedRole?: string
  onSearchChange: (next: { tab?: DatabaseTab; role?: string }) => void
}

export function DatabaseView({
  mount,
  activeTab,
  selectedRole,
  onSearchChange,
}: DatabaseViewProps) {
  const cleanMount = normalizeMountPath(mount)

  return (
    <Page>
      <PageHeader context={`${cleanMount} /`} title="Database" />
      <Tabs
        value={activeTab}
        onValueChange={(next) => {
          if (next === 'roles' || next === 'credentials') {
            onSearchChange({ tab: next, role: selectedRole })
          }
        }}
      >
        <PageTabsList>
          <PageTabsTrigger value="roles">Roles</PageTabsTrigger>
          <PageTabsTrigger value="credentials">Credentials</PageTabsTrigger>
        </PageTabsList>

        <PageTabsPanel value="roles">
          <RolesTab
            mount={cleanMount}
            onGenerateCredentials={(role) => onSearchChange({ tab: 'credentials', role })}
          />
        </PageTabsPanel>

        <PageTabsPanel value="credentials">
          <CredentialsTab
            mount={cleanMount}
            selectedRole={selectedRole}
            onSelectRole={(role) => onSearchChange({ tab: 'credentials', role })}
          />
        </PageTabsPanel>
      </Tabs>
    </Page>
  )
}
