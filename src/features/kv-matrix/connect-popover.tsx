import { envDotClass } from '@/components/layout/page'
import { useMemo, useState } from 'react'
import { CodeBlock } from '@/components/ui/code-block'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuthSession } from '@/features/auth/auth-store'
import { normalizeMountPath } from '@/lib/utils'
import { cn } from '@/lib/utils'
import { buildEnvSubPath } from './matrix-builder'

export interface ConnectPopoverProps {
  mount: string
  app: string
  environments: readonly string[]
  defaultEnv?: string
}

type SnippetTab = 'cli' | 'env' | 'kubernetes' | 'node' | 'python' | 'go'

function defaultBaoAddress(): string {
  return typeof window !== 'undefined' && window.location.origin
    ? window.location.origin
    : 'https://openbao.example.com'
}

function kubeName(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 56) || 'app-secrets'
  )
}

export function ConnectPopover({ mount, app, environments, defaultEnv }: ConnectPopoverProps) {
  const session = useAuthSession()
  const initialEnv =
    defaultEnv && environments.includes(defaultEnv) ? defaultEnv : (environments[0] ?? 'production')
  const [env, setEnv] = useState(initialEnv)
  const [addr, setAddr] = useState(defaultBaoAddress)
  const [tab, setTab] = useState<SnippetTab>('cli')

  const cleanMount = normalizeMountPath(mount) || 'secret'
  const subPath = buildEnvSubPath(app, env)
  const cleanAddr = addr.trim().replace(/\/+$/, '') || 'https://openbao.example.com'
  const namespace = session?.namespace?.trim() ?? ''
  const resourceName = kubeName(`${app}-${env}`)

  const snippets = useMemo(() => {
    const nsLine = namespace ? `\nexport BAO_NAMESPACE="${namespace}"` : ''
    const nsHeader = namespace ? ` \\\n  -H "X-Vault-Namespace: ${namespace}"` : ''
    const nsField = namespace ? `\n      namespace: "${namespace}"` : ''

    const cli = [
      `export BAO_ADDR="${cleanAddr}"`,
      `export BAO_TOKEN="<your-openbao-token>"${nsLine}`,
      '',
      `bao kv get -mount=${cleanMount} ${subPath}`,
      '',
      `# Export into your shell`,
      `eval "$(bao kv get -mount=${cleanMount} -format=json ${subPath} \\`,
      `  | jq -r '.data.data | to_entries[] | "export \\(.key)=\\(.value | @sh)"')"`,
    ].join('\n')

    const dotenv = [
      `export BAO_ADDR="${cleanAddr}"`,
      `export BAO_TOKEN="<your-openbao-token>"${nsLine}`,
      '',
      `curl -sS -H "X-Vault-Token: $BAO_TOKEN"${nsHeader} \\`,
      `  "$BAO_ADDR/v1/${cleanMount}/data/${subPath}" \\`,
      `  | jq -r '.data.data | to_entries[] | "\\(.key)=\\(.value | @sh)"' > .env && chmod 600 .env`,
    ].join('\n')

    const kubernetes = [
      `apiVersion: external-secrets.io/v1beta1`,
      `kind: ExternalSecret`,
      `metadata:`,
      `  name: ${resourceName}`,
      `  namespace: default`,
      `spec:`,
      `  refreshInterval: 1m`,
      `  secretStoreRef:`,
      `    name: openbao-${kubeName(cleanMount)}`,
      `    kind: ClusterSecretStore`,
      `  target:`,
      `    name: ${resourceName}`,
      `    creationPolicy: Owner`,
      `  dataFrom:`,
      `    - extract:`,
      `        key: ${subPath}`,
      `---`,
      `apiVersion: external-secrets.io/v1beta1`,
      `kind: ClusterSecretStore`,
      `metadata:`,
      `  name: openbao-${kubeName(cleanMount)}`,
      `  namespace: default`,
      `spec:`,
      `  provider:`,
      `    vault:`,
      `      server: "${cleanAddr}"`,
      `      path: "${cleanMount}"`,
      `      version: "v2"${nsField}`,
      `      auth:`,
      `        kubernetes:`,
      `          mountPath: "kubernetes"`,
      `          role: "${kubeName(app)}-reader"`,
      `          serviceAccountRef:`,
      `            name: "${kubeName(app)}"`,
      `            namespace: default`,
    ].join('\n')

    const node = [
      `const addr = process.env.BAO_ADDR ?? "${cleanAddr}"`,
      `const token = process.env.BAO_TOKEN`,
      `if (!token) throw new Error("Missing BAO_TOKEN")`,
      ``,
      `const res = await fetch(\`\${addr}/v1/${cleanMount}/data/${subPath}\`, {`,
      `  headers: { "X-Vault-Token": token${namespace ? `, "X-Vault-Namespace": "${namespace}"` : ''} },`,
      `})`,
      `if (!res.ok) throw new Error(\`OpenBao request failed (\${res.status})\`)`,
      `const payload = await res.json()`,
      `const secrets: Record<string, string> = payload.data.data`,
    ].join('\n')

    const python = [
      `import os, requests`,
      ``,
      `addr = os.environ.get("BAO_ADDR", "${cleanAddr}")`,
      `token = os.environ["BAO_TOKEN"]`,
      `headers = {"X-Vault-Token": token${namespace ? `, "X-Vault-Namespace": "${namespace}"` : ''}}`,
      ``,
      `res = requests.get(f"{addr}/v1/${cleanMount}/data/${subPath}", headers=headers)`,
      `res.raise_for_status()`,
      `secrets = res.json()["data"]["data"]`,
    ].join('\n')

    const go = [
      `package main`,
      ``,
      `import (`,
      `\t"context"`,
      `\t"fmt"`,
      `\t"os"`,
      ``,
      `\tbao "github.com/openbao/openbao/api/v2"`,
      `)`,
      ``,
      `func main() {`,
      `\tcfg := bao.DefaultConfig()`,
      `\tcfg.Address = os.Getenv("BAO_ADDR")`,
      `\tclient, _ := bao.NewClient(cfg)`,
      `\tclient.SetToken(os.Getenv("BAO_TOKEN"))`,
      `\tsecret, err := client.KVv2("${cleanMount}").Get(context.Background(), "${subPath}")`,
      `\tif err != nil { panic(err) }`,
      `\tfor k, v := range secret.Data { fmt.Printf("%s=%v\\n", k, v) }`,
      `}`,
    ].join('\n')

    return { cli, dotenv, kubernetes, node, python, go }
  }, [cleanAddr, cleanMount, namespace, subPath, resourceName, app])

  return (
    <div className="w-[min(92vw,560px)] space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <Label htmlFor="connect-env">Environment</Label>
          <Select
            value={env}
            onValueChange={(v) => {
              if (v) setEnv(v)
            }}
          >
            <SelectTrigger id="connect-env">
              <SelectValue>
                <span className="inline-flex items-center gap-1.5">
                  <span className={cn('size-1.5 rounded-full', envDotClass(env))} />
                  {env}
                </span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {environments.map((e) => (
                <SelectItem key={e} value={e}>
                  {e}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="connect-addr">Server address</Label>
          <Input
            id="connect-addr"
            value={addr}
            onChange={(e) => setAddr(e.target.value)}
            className="font-mono"
          />
        </div>
      </div>

      <Tabs
        value={tab}
        onValueChange={(v) => {
          if (
            v === 'cli' ||
            v === 'env' ||
            v === 'kubernetes' ||
            v === 'node' ||
            v === 'python' ||
            v === 'go'
          ) {
            setTab(v)
          }
        }}
      >
        <TabsList className="w-full justify-start">
          <TabsTrigger value="cli">CLI</TabsTrigger>
          <TabsTrigger value="env">.env</TabsTrigger>
          <TabsTrigger value="kubernetes">Kubernetes</TabsTrigger>
          <TabsTrigger value="node">Node</TabsTrigger>
          <TabsTrigger value="python">Python</TabsTrigger>
          <TabsTrigger value="go">Go</TabsTrigger>
        </TabsList>
        <TabsContent value="cli">
          <CodeBlock label="bash" value={snippets.cli} />
        </TabsContent>
        <TabsContent value="env">
          <CodeBlock label="bash" value={snippets.dotenv} />
        </TabsContent>
        <TabsContent value="kubernetes">
          <CodeBlock
            label="external-secret.yaml"
            value={snippets.kubernetes}
            maxHeightClass="max-h-80"
          />
        </TabsContent>
        <TabsContent value="node">
          <CodeBlock label="secrets.ts" value={snippets.node} />
        </TabsContent>
        <TabsContent value="python">
          <CodeBlock label="secrets.py" value={snippets.python} />
        </TabsContent>
        <TabsContent value="go">
          <CodeBlock label="main.go" value={snippets.go} />
        </TabsContent>
      </Tabs>
      <p className="font-mono text-2xs text-fg-subtle">
        GET /v1/{cleanMount}/data/{subPath}
      </p>
    </div>
  )
}
