import type { OpenBaoClient } from '@/lib/openbao/client'
import {
  parseCustomMetadata,
  serializeCustomMetadata,
  type AppUiMetadata,
  type KeyUiMetadata,
} from '@/lib/openbao/metadata'
import type { KvMetadata } from '@/lib/openbao/schemas'
import { buildEnvSubPath, type EnvCapabilities } from './matrix-builder'

export type MetadataPanelTarget = { mode: 'app' } | { mode: 'key'; key: string }

export interface MetadataSaveContext {
  client: Pick<OpenBaoClient, 'updateKvMetadata'>
  mount: string
  app: string
  environments: readonly string[]
  metadataByEnv: Record<string, KvMetadata | null | undefined>
  capabilitiesByEnv: Record<string, EnvCapabilities>
  invalidate: (env: string) => Promise<void> | void
}

function writableMetaEnvs(ctx: MetadataSaveContext): string[] {
  return ctx.environments.filter((env) => ctx.capabilitiesByEnv[env]?.canWriteMeta)
}

export async function saveAppUiMetadata(
  ctx: MetadataSaveContext,
  app: AppUiMetadata,
): Promise<number> {
  const targets = writableMetaEnvs(ctx)
  for (const env of targets) {
    const parsed = parseCustomMetadata(ctx.metadataByEnv[env]?.custom_metadata)
    const serialized = serializeCustomMetadata({
      app,
      keys: parsed.keys,
      unmanaged: parsed.unmanaged,
    })
    if (serialized.exceedsKeyLimit || serialized.oversizedKeys.length > 0) {
      throw new Error(
        `Metadata for ${env} exceeds OpenBao limits. Shorten the description or tags.`,
      )
    }
    await ctx.client.updateKvMetadata({
      mount: ctx.mount,
      path: buildEnvSubPath(ctx.app, env),
      customMetadata: serialized.customMetadata,
    })
    await ctx.invalidate(env)
  }
  return targets.length
}

export async function saveKeyUiMetadata(
  ctx: MetadataSaveContext,
  key: string,
  meta: KeyUiMetadata,
): Promise<number> {
  const targets = writableMetaEnvs(ctx)
  for (const env of targets) {
    const parsed = parseCustomMetadata(ctx.metadataByEnv[env]?.custom_metadata)
    const nextKeys = { ...parsed.keys, [key]: meta }
    const serialized = serializeCustomMetadata({
      app: parsed.app,
      keys: nextKeys,
      unmanaged: parsed.unmanaged,
    })
    if (serialized.exceedsKeyLimit || serialized.oversizedKeys.length > 0) {
      throw new Error(
        `Metadata for ${env} exceeds OpenBao limits. Shorten the description or tags.`,
      )
    }
    await ctx.client.updateKvMetadata({
      mount: ctx.mount,
      path: buildEnvSubPath(ctx.app, env),
      customMetadata: serialized.customMetadata,
    })
    await ctx.invalidate(env)
  }
  return targets.length
}

export function readEnvOrder(
  environments: readonly string[],
  metadataByEnv: Record<string, KvMetadata | null | undefined>,
): string[] {
  for (const env of environments) {
    const raw = metadataByEnv[env]?.custom_metadata?.['ui.env_order']
    if (raw) {
      const order = raw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => environments.includes(s))
      const rest = environments.filter((e) => !order.includes(e))
      return [...order, ...rest]
    }
  }
  return [...environments]
}

export async function saveEnvOrder(
  ctx: MetadataSaveContext,
  order: readonly string[],
): Promise<void> {
  const targets = writableMetaEnvs(ctx)
  for (const env of targets) {
    const parsed = parseCustomMetadata(ctx.metadataByEnv[env]?.custom_metadata)
    const serialized = serializeCustomMetadata({
      app: parsed.app,
      keys: parsed.keys,
      unmanaged: { ...parsed.unmanaged, 'ui.env_order': order.join(',') },
    })
    await ctx.client.updateKvMetadata({
      mount: ctx.mount,
      path: buildEnvSubPath(ctx.app, env),
      customMetadata: serialized.customMetadata,
    })
    await ctx.invalidate(env)
  }
}
