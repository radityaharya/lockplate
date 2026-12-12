export interface IdentityAlias {
  id: string
  name: string
  mountPath: string
  mountType: string
}

export interface IdentityEntitySummary {
  id: string
  name: string
  aliases: IdentityAlias[]
}

export interface IdentityEntityDetail {
  id: string
  name: string
  policies: string[]
  aliases: IdentityAlias[]
  disabled: boolean
  metadata: Record<string, string>
  groupIds: string[]
}

export interface IdentityGroupSummary {
  id: string
  name: string
  type: string
  aliasName: string
  memberEntityIds: string[]
  memberGroupIds: string[]
}

export interface IdentityGroupDetail {
  id: string
  name: string
  type: string
  alias: string
  policies: string[]
  memberEntityIds: string[]
  memberGroupIds: string[]
  disabled: boolean
}

export interface AuthMethodEntry {
  path: string
  type: string
  description: string
  accessor: string
  defaultLeaseTtl: number
  maxLeaseTtl: number
  local: boolean
  sealWrap: boolean
}

export interface SysMountEntry {
  path: string
  type: string
  description: string
  accessor: string
  pluginVersion: string
  runningPluginVersion: string
  defaultLeaseTtl: number
  maxLeaseTtl: number
  local: boolean
  sealWrap: boolean
  optionsVersion: string
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

function asStringRecord(value: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, val] of Object.entries(asRecord(value))) {
    if (typeof val === 'string') out[key] = val
  }
  return out
}

function parseIdentityAliases(value: unknown): IdentityAlias[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => {
    const rec = asRecord(item)
    return {
      id: asString(rec.id),
      name: asString(rec.name),
      mountPath: asString(rec.mount_path),
      mountType: asString(rec.mount_type),
    }
  })
}

export function parseIdentityEntityList(
  data: Record<string, unknown> | null,
): IdentityEntitySummary[] {
  if (!data) return []
  const keys = asStringArray(data.keys)
  const keyInfo = asRecord(data.key_info)
  const ids = keys.length > 0 ? keys : Object.keys(keyInfo)
  return ids
    .map((id) => {
      const info = asRecord(keyInfo[id])
      return {
        id,
        name: asString(info.name) || id,
        aliases: parseIdentityAliases(info.aliases),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function parseIdentityEntityDetail(data: Record<string, unknown>): IdentityEntityDetail {
  return {
    id: asString(data.id),
    name: asString(data.name),
    policies: asStringArray(data.policies),
    aliases: parseIdentityAliases(data.aliases),
    disabled: data.disabled === true,
    metadata: asStringRecord(data.metadata),
    groupIds: asStringArray(data.group_ids),
  }
}

function parseGroupAlias(value: unknown): string {
  const rec = asRecord(value)
  return asString(rec.name)
}

export function parseIdentityGroupList(
  data: Record<string, unknown> | null,
): IdentityGroupSummary[] {
  if (!data) return []
  const keys = asStringArray(data.keys)
  const keyInfo = asRecord(data.key_info)
  const ids = keys.length > 0 ? keys : Object.keys(keyInfo)
  return ids
    .map((id) => {
      const info = asRecord(keyInfo[id])
      return {
        id,
        name: asString(info.name) || id,
        type: asString(info.type),
        aliasName: parseGroupAlias(info.alias),
        memberEntityIds: asStringArray(info.member_entity_ids),
        memberGroupIds: asStringArray(info.member_group_ids),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function parseIdentityGroupDetail(data: Record<string, unknown>): IdentityGroupDetail {
  return {
    id: asString(data.id),
    name: asString(data.name),
    type: asString(data.type),
    alias: parseGroupAlias(data.alias),
    policies: asStringArray(data.policies),
    memberEntityIds: asStringArray(data.member_entity_ids),
    memberGroupIds: asStringArray(data.member_group_ids),
    disabled: data.disabled === true,
  }
}

export function parseMountRecordList(
  data: Record<string, unknown> | null,
): AuthMethodEntry[] & SysMountEntry[] {
  if (!data) return [] as AuthMethodEntry[] & SysMountEntry[]
  const entries = Object.entries(data)
    .map(([path, raw]) => {
      const rec = asRecord(raw)
      const config = asRecord(rec.config)
      const options = rec.options
      const optionsVersion =
        options && typeof options === 'object' && !Array.isArray(options)
          ? String((options as Record<string, unknown>).version ?? '')
          : ''
      return {
        path,
        type: asString(rec.type),
        description: asString(rec.description),
        accessor: asString(rec.accessor),
        pluginVersion: asString(rec.plugin_version),
        runningPluginVersion: asString(rec.running_plugin_version),
        defaultLeaseTtl: asNumber(config.default_lease_ttl),
        maxLeaseTtl: asNumber(config.max_lease_ttl),
        local: rec.local === true,
        sealWrap: rec.seal_wrap === true,
        optionsVersion,
      }
    })
    .sort((a, b) => a.path.localeCompare(b.path))
  return entries as AuthMethodEntry[] & SysMountEntry[]
}
