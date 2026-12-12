import {
  Page,
  PageHeader,
  PageTabsList,
  PageTabsPanel,
  PageTabsTrigger,
} from '@/components/layout/page'
import { Tabs } from '@/components/ui/tabs'
import { normalizeMountPath } from '@/lib/utils'
import { CertsTab } from './pki/certs-tab'
import { IssueTab } from './pki/issue-tab'
import { CaTab, RolesTab } from './pki/roles-ca-tabs'

export type PkiTab = 'certs' | 'issue' | 'roles' | 'ca'

export interface PkiViewProps {
  mount: string
  activeTab: PkiTab
  selectedRole?: string
  selectedSerial?: string
  onSearchChange: (next: { tab?: PkiTab; role?: string; serial?: string }) => void
}

function isPkiTab(value: unknown): value is PkiTab {
  return value === 'certs' || value === 'issue' || value === 'roles' || value === 'ca'
}

/* ------------------------------------------------------------------- view */

export function PkiView({
  mount,
  activeTab,
  selectedRole,
  selectedSerial,
  onSearchChange,
}: PkiViewProps) {
  const cleanMount = normalizeMountPath(mount)

  return (
    <Page>
      <PageHeader context={`${cleanMount} /`} title="PKI" />
      <Tabs
        value={activeTab}
        onValueChange={(next) => {
          if (isPkiTab(next))
            onSearchChange({ tab: next, role: selectedRole, serial: selectedSerial })
        }}
      >
        <PageTabsList>
          <PageTabsTrigger value="certs">Certificates</PageTabsTrigger>
          <PageTabsTrigger value="issue">Issue</PageTabsTrigger>
          <PageTabsTrigger value="roles">Roles</PageTabsTrigger>
          <PageTabsTrigger value="ca">CA</PageTabsTrigger>
        </PageTabsList>

        <PageTabsPanel value="certs">
          <CertsTab
            mount={cleanMount}
            selectedSerial={selectedSerial}
            onSelectSerial={(serial) =>
              onSearchChange({ tab: 'certs', role: selectedRole, serial })
            }
          />
        </PageTabsPanel>

        <PageTabsPanel value="issue">
          <IssueTab
            mount={cleanMount}
            selectedRole={selectedRole}
            onSelectRole={(role) => onSearchChange({ tab: 'issue', role, serial: selectedSerial })}
            onInspectSerial={(serial) =>
              onSearchChange({ tab: 'certs', role: selectedRole, serial })
            }
          />
        </PageTabsPanel>

        <PageTabsPanel value="roles">
          <RolesTab
            mount={cleanMount}
            onIssueWithRole={(role) =>
              onSearchChange({ tab: 'issue', role, serial: selectedSerial })
            }
          />
        </PageTabsPanel>

        <PageTabsPanel value="ca">
          <CaTab mount={cleanMount} />
        </PageTabsPanel>
      </Tabs>
    </Page>
  )
}

export { parseCertPem } from './pki/cert-parser'
export type { ParsedCertSummary } from './pki/cert-parser'
