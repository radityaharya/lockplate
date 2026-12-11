import { z } from 'zod'

export const baoAuthSchema = z.object({
  client_token: z.string(),
  accessor: z.string().optional(),
  policies: z.array(z.string()).default([]),
  token_policies: z.array(z.string()).optional(),
  metadata: z.record(z.string(), z.string()).nullable().optional(),
  lease_duration: z.number().default(0),
  renewable: z.boolean().default(false),
  entity_id: z.string().optional(),
  token_type: z.string().optional(),
  orphan: z.boolean().optional(),
})

export type BaoAuth = z.infer<typeof baoAuthSchema>

export const baoErrorPayloadSchema = z.object({
  errors: z.array(z.string()).default([]),
})

export function baoResponseSchema<T extends z.ZodType>(dataSchema: T) {
  return z.object({
    request_id: z.string().optional(),
    lease_id: z.string().optional(),
    renewable: z.boolean().optional(),
    lease_duration: z.number().optional(),
    data: dataSchema.nullable().optional(),
    wrap_info: z.unknown().nullable().optional(),
    warnings: z.array(z.string()).nullable().optional(),
    auth: baoAuthSchema.nullable().optional(),
  })
}

// ---------------------------------------------------------------------------
// System & Auth
// ---------------------------------------------------------------------------

export const sysHealthSchema = z.object({
  initialized: z.boolean(),
  sealed: z.boolean(),
  standby: z.boolean().optional(),
  performance_standby: z.boolean().optional(),
  replication_performance_mode: z.string().optional(),
  replication_dr_mode: z.string().optional(),
  server_time_utc: z.number().optional(),
  version: z.string().default('unknown'),
  cluster_name: z.string().optional(),
  cluster_id: z.string().optional(),
})

export type SysHealth = z.infer<typeof sysHealthSchema>

export const tokenSelfSchema = z.object({
  accessor: z.string().default(''),
  creation_time: z.number().default(0),
  creation_ttl: z.number().default(0),
  display_name: z.string().default('token'),
  entity_id: z.string().default(''),
  expire_time: z.string().nullable().optional(),
  explicit_max_ttl: z.number().default(0),
  id: z.string().optional(),
  issue_time: z.string().optional(),
  meta: z.record(z.string(), z.string()).nullable().optional(),
  num_uses: z.number().default(0),
  orphan: z.boolean().default(false),
  path: z.string().default('auth/token/create'),
  policies: z.array(z.string()).default([]),
  renewable: z.boolean().default(false),
  ttl: z.number().default(0),
  type: z.string().default('service'),
})

export type TokenSelf = z.infer<typeof tokenSelfSchema>

export const oidcAuthUrlDataSchema = z.object({
  auth_url: z.url({ protocol: /^https?$/ }),
})

export const uiMountConfigSchema = z.object({
  default_lease_ttl: z.number().optional(),
  max_lease_ttl: z.number().optional(),
  force_no_cache: z.boolean().optional(),
  listing_visibility: z.string().optional(),
})

export const uiMountEntrySchema = z.object({
  accessor: z.string().optional(),
  config: uiMountConfigSchema.optional(),
  description: z.string().default(''),
  external_entropy_access: z.boolean().optional(),
  local: z.boolean().optional(),
  options: z.record(z.string(), z.unknown()).nullable().optional(),
  plugin_version: z.string().optional(),
  running_plugin_version: z.string().optional(),
  seal_wrap: z.boolean().optional(),
  type: z.string(),
  uuid: z.string().optional(),
})

export type UiMountEntry = z.infer<typeof uiMountEntrySchema>

export const uiMountsDataSchema = z.object({
  secret: z.record(z.string(), uiMountEntrySchema).default({}),
  auth: z.record(z.string(), uiMountEntrySchema).default({}),
})

export type UiMountsData = z.infer<typeof uiMountsDataSchema>

export const capabilitySchema = z.enum([
  'create',
  'read',
  'update',
  'patch',
  'delete',
  'list',
  'sudo',
  'deny',
  'root',
])

export type Capability = z.infer<typeof capabilitySchema>

export const capabilitiesSelfResponseSchema = z.object({
  capabilities: z.array(z.string()).optional(),
  data: z.record(z.string(), z.unknown()).nullable().optional(),
})

export const aclPolicyListDataSchema = z.object({
  keys: z.array(z.string()).default([]),
  policies: z.array(z.string()).optional(),
})

export const aclPolicyReadDataSchema = z.object({
  name: z.string(),
  policy: z.string(),
  rules: z.string().optional(),
})

export type AclPolicy = z.infer<typeof aclPolicyReadDataSchema>

// ---------------------------------------------------------------------------
// KV v2
// ---------------------------------------------------------------------------

export const kvListDataSchema = z.object({
  keys: z.array(z.string()).default([]),
})

export const kvSecretMetadataInfoSchema = z.object({
  created_time: z.string().nullable().optional(),
  custom_metadata: z.record(z.string(), z.string()).nullable().optional(),
  deletion_time: z.string().nullable().optional(),
  destroyed: z.boolean().default(false),
  version: z.number(),
})

export type KvSecretVersionInfo = z.infer<typeof kvSecretMetadataInfoSchema>

export const kvReadDataSchema = z.object({
  data: z.record(z.string(), z.unknown()).nullable().default({}),
  metadata: kvSecretMetadataInfoSchema,
})

export type KvReadSecret = z.infer<typeof kvReadDataSchema>

export const kvVersionEntrySchema = z.object({
  created_time: z.string().nullable().optional(),
  deletion_time: z.string().nullable().optional(),
  destroyed: z.boolean().default(false),
})

export type KvVersionEntry = z.infer<typeof kvVersionEntrySchema>

export const kvReadMetadataSchema = z.object({
  cas_required: z.boolean().default(false),
  created_time: z.string().nullable().optional(),
  current_version: z.number().default(0),
  custom_metadata: z.record(z.string(), z.string()).nullable().optional(),
  delete_version_after: z.string().optional(),
  max_versions: z.number().default(0),
  oldest_version: z.number().default(0),
  updated_time: z.string().nullable().optional(),
  versions: z.record(z.string(), kvVersionEntrySchema).default({}),
})

export type KvMetadata = z.infer<typeof kvReadMetadataSchema>

export const kvWriteResultSchema = kvSecretMetadataInfoSchema

// ---------------------------------------------------------------------------
// Transit Engine
// ---------------------------------------------------------------------------

export const transitKeyListDataSchema = z.object({
  keys: z.array(z.string()).default([]),
})

export const transitKeyReadDataSchema = z.object({
  allow_plaintext_backup: z.boolean().default(false),
  auto_rotate_period: z.number().optional(),
  convergent_encryption: z.boolean().default(false),
  deletion_allowed: z.boolean().default(false),
  derived: z.boolean().default(false),
  exportable: z.boolean().default(false),
  imported_key: z.boolean().optional(),
  keys: z.record(z.string(), z.unknown()).default({}),
  latest_version: z.number().default(1),
  min_available_version: z.number().default(0),
  min_decryption_version: z.number().default(1),
  min_encryption_version: z.number().default(0),
  name: z.string(),
  supports_decryption: z.boolean().default(false),
  supports_derivation: z.boolean().default(false),
  supports_encryption: z.boolean().default(false),
  supports_signing: z.boolean().default(false),
  type: z.string(),
})

export type TransitKeyInfo = z.infer<typeof transitKeyReadDataSchema>

export const transitEncryptDataSchema = z.object({
  ciphertext: z.string(),
  key_version: z.number().optional(),
})

export const transitDecryptDataSchema = z.object({
  plaintext: z.string(),
})

export const transitSignDataSchema = z.object({
  signature: z.string(),
  key_version: z.number().optional(),
})

export const transitVerifyDataSchema = z.object({
  valid: z.boolean(),
})

export const transitHmacDataSchema = z.object({
  hmac: z.string(),
})

// ---------------------------------------------------------------------------
// PKI Engine
// ---------------------------------------------------------------------------

export const pkiListDataSchema = z.object({
  keys: z.array(z.string()).default([]),
})

export const pkiRoleDataSchema = z.object({
  allow_any_name: z.boolean().optional(),
  allow_bare_domains: z.boolean().optional(),
  allow_ip_sans: z.boolean().optional(),
  allow_localhost: z.boolean().optional(),
  allow_subdomains: z.boolean().optional(),
  allow_wildcard_certificates: z.boolean().optional(),
  allowed_domains: z.array(z.string()).default([]),
  key_bits: z.number().optional(),
  key_type: z.string().optional(),
  max_ttl: z.union([z.number(), z.string()]).optional(),
  ttl: z.union([z.number(), z.string()]).optional(),
})

export type PkiRole = z.infer<typeof pkiRoleDataSchema>

export const pkiIssueDataSchema = z.object({
  ca_chain: z.array(z.string()).optional(),
  certificate: z.string(),
  expiration: z.number(),
  issuing_ca: z.string().optional(),
  private_key: z.string().optional(),
  private_key_type: z.string().optional(),
  serial_number: z.string(),
})

export type PkiIssuedCert = z.infer<typeof pkiIssueDataSchema>

export const pkiCertReadDataSchema = z.object({
  certificate: z.string(),
  revocation_time: z.number().default(0),
  revocation_time_rfc3339: z.string().optional(),
  issuer_id: z.string().optional(),
})

export type PkiCertRecord = z.infer<typeof pkiCertReadDataSchema>

export const pkiRevokeDataSchema = z.object({
  revocation_time: z.number(),
  revocation_time_rfc3339: z.string().optional(),
  state: z.string().optional(),
})

// ---------------------------------------------------------------------------
// Database Engine & Leases
// ---------------------------------------------------------------------------

export const dbListRolesDataSchema = z.object({
  keys: z.array(z.string()).default([]),
})

export const dbRoleDataSchema = z.object({
  db_name: z.string(),
  default_ttl: z.number().optional(),
  max_ttl: z.number().optional(),
  creation_statements: z.array(z.string()).default([]),
  revocation_statements: z.array(z.string()).default([]),
  renew_statements: z.array(z.string()).default([]),
})

export type DbRole = z.infer<typeof dbRoleDataSchema>

export const dbCredsDataSchema = z.object({
  username: z.string(),
  password: z.string(),
})

export const leaseRenewResponseSchema = z.object({
  lease_id: z.string(),
  lease_duration: z.number(),
  renewable: z.boolean(),
})
