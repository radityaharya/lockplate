import { describe, expect, test } from 'bun:test'
import {
  baoErrorPayloadSchema,
  baoResponseSchema,
  capabilitiesSelfResponseSchema,
  dbCredsDataSchema,
  kvReadDataSchema,
  kvReadMetadataSchema,
  pkiIssueDataSchema,
  sysHealthSchema,
  tokenSelfSchema,
  transitKeyReadDataSchema,
  uiMountsDataSchema,
} from './schemas'

describe('OpenBao Zod v4 schemas', () => {
  test('sysHealthSchema parses full payload, defaults version, and rejects missing required flags', () => {
    const full = sysHealthSchema.parse({
      initialized: true,
      sealed: false,
      standby: false,
      performance_standby: false,
      replication_performance_mode: 'disabled',
      replication_dr_mode: 'disabled',
      server_time_utc: 1733900000,
      version: '2.2.0',
      cluster_name: 'openbao-cluster-1',
      cluster_id: 'cid-1234',
    })
    expect(full.initialized).toBe(true)
    expect(full.sealed).toBe(false)
    expect(full.version).toBe('2.2.0')

    const minimal = sysHealthSchema.parse({
      initialized: true,
      sealed: true,
    })
    expect(minimal.version).toBe('unknown')

    expect(sysHealthSchema.safeParse({ initialized: true }).success).toBe(false)
  })

  test('tokenSelfSchema parses full token lookup payload and applies defaults', () => {
    const full = tokenSelfSchema.parse({
      accessor: 'acc-123',
      creation_time: 1733900000,
      creation_ttl: 3600,
      display_name: 'developer-engineer',
      entity_id: 'ent-1',
      expire_time: '2026-12-12T00:00:00Z',
      explicit_max_ttl: 0,
      id: 'hvs.example',
      issue_time: '2026-12-11T00:00:00Z',
      meta: { role: 'developer', team: 'platform' },
      num_uses: 0,
      orphan: true,
      path: 'auth/token/create',
      policies: ['default', 'developer-standard'],
      renewable: true,
      ttl: 3500,
      type: 'service',
    })
    expect(full.display_name).toBe('developer-engineer')
    expect(full.policies).toEqual(['default', 'developer-standard'])
    expect(full.meta).toEqual({ role: 'developer', team: 'platform' })

    const defaults = tokenSelfSchema.parse({})
    expect(defaults.display_name).toBe('token')
    expect(defaults.policies).toEqual([])
    expect(defaults.renewable).toBe(false)
    expect(defaults.type).toBe('service')
  })

  test('uiMountsDataSchema parses secret and auth mounts and defaults empty maps', () => {
    const parsed = uiMountsDataSchema.parse({
      secret: {
        'secret/': {
          type: 'kv',
          description: 'KV v2 secrets',
          options: { version: '2' },
          config: { default_lease_ttl: 0, max_lease_ttl: 0 },
        },
        'transit/': {
          type: 'transit',
          options: null,
        },
      },
      auth: {
        'token/': {
          type: 'token',
          accessor: 'auth_token_123',
        },
      },
    })

    expect(parsed.secret['secret/']?.type).toBe('kv')
    expect(parsed.secret['transit/']?.description).toBe('')
    expect(parsed.auth['token/']?.type).toBe('token')

    const empty = uiMountsDataSchema.parse({})
    expect(empty).toEqual({ secret: {}, auth: {} })

    expect(
      uiMountsDataSchema.safeParse({
        secret: { 'bad/': { description: 'missing type' } },
      }).success,
    ).toBe(false)
  })

  test('capabilitiesSelfResponseSchema supports data map, top-level capabilities, and null data', () => {
    const mapPayload = capabilitiesSelfResponseSchema.parse({
      data: {
        'secret/data/payments-api/development': ['create', 'read', 'update', 'delete'],
        'secret/data/payments-api/production': ['read'],
      },
    })
    expect(mapPayload.data?.['secret/data/payments-api/production']).toEqual(['read'])

    const topLevel = capabilitiesSelfResponseSchema.parse({
      capabilities: ['root'],
      data: null,
    })
    expect(topLevel.capabilities).toEqual(['root'])
    expect(topLevel.data).toBeNull()
  })

  test('kvReadDataSchema parses secret data + metadata and handles null data', () => {
    const active = kvReadDataSchema.parse({
      data: {
        DATABASE_URL: 'postgres://localhost/app',
        DEBUG: 'true',
      },
      metadata: {
        created_time: '2026-12-11T00:00:00Z',
        custom_metadata: { 'ui.owner': 'payments-platform' },
        deletion_time: '',
        destroyed: false,
        version: 3,
      },
    })
    expect(active.data?.['DATABASE_URL']).toBe('postgres://localhost/app')
    expect(active.metadata.version).toBe(3)
    expect(active.metadata.destroyed).toBe(false)

    const deletedVersion = kvReadDataSchema.parse({
      data: null,
      metadata: {
        version: 1,
        deletion_time: '2026-12-11T01:00:00Z',
        destroyed: true,
      },
    })
    expect(deletedVersion.data).toBeNull()
    expect(deletedVersion.metadata.destroyed).toBe(true)

    expect(kvReadDataSchema.safeParse({ data: {}, metadata: {} }).success).toBe(false)
  })

  test('kvReadMetadataSchema parses version history, custom_metadata, and defaults', () => {
    const meta = kvReadMetadataSchema.parse({
      cas_required: true,
      created_time: '2026-12-11T00:00:00Z',
      current_version: 2,
      custom_metadata: { 'ui.owner': 'web-experience', 'ui.tags': 'frontend,spa' },
      delete_version_after: '0s',
      max_versions: 10,
      oldest_version: 1,
      updated_time: '2026-12-11T00:10:00Z',
      versions: {
        '1': { created_time: '2026-12-11T00:00:00Z', deletion_time: '', destroyed: false },
        '2': { created_time: '2026-12-11T00:10:00Z', deletion_time: '', destroyed: false },
      },
    })
    expect(meta.cas_required).toBe(true)
    expect(meta.current_version).toBe(2)
    expect(Object.keys(meta.versions)).toEqual(['1', '2'])

    const defaults = kvReadMetadataSchema.parse({})
    expect(defaults.cas_required).toBe(false)
    expect(defaults.current_version).toBe(0)
    expect(defaults.versions).toEqual({})
  })

  test('transitKeyReadDataSchema parses symmetric and signing transit keys', () => {
    const aes = transitKeyReadDataSchema.parse({
      name: 'app-pii',
      type: 'aes256-gcm96',
      latest_version: 2,
      min_decryption_version: 1,
      supports_encryption: true,
      supports_decryption: true,
      supports_signing: false,
      keys: { '1': 1733900000, '2': 1733900100 },
    })
    expect(aes.name).toBe('app-pii')
    expect(aes.supports_encryption).toBe(true)
    expect(aes.supports_signing).toBe(false)
    expect(aes.exportable).toBe(false)

    const ed25519 = transitKeyReadDataSchema.parse({
      name: 'jwt-signing',
      type: 'ed25519',
      supports_signing: true,
      keys: { '1': { public_key: 'base64pub' } },
    })
    expect(ed25519.supports_signing).toBe(true)
    expect(ed25519.latest_version).toBe(1)

    expect(transitKeyReadDataSchema.safeParse({ name: 'missing-type' }).success).toBe(false)
  })

  test('pkiIssueDataSchema parses issued certificate payload and validates required fields', () => {
    const issued = pkiIssueDataSchema.parse({
      ca_chain: ['-----BEGIN CERTIFICATE-----\nCA\n-----END CERTIFICATE-----'],
      certificate: '-----BEGIN CERTIFICATE-----\nLEAF\n-----END CERTIFICATE-----',
      expiration: 1765436400,
      issuing_ca: '-----BEGIN CERTIFICATE-----\nCA\n-----END CERTIFICATE-----',
      private_key: '-----BEGIN RSA PRIVATE KEY-----\nKEY\n-----END RSA PRIVATE KEY-----',
      private_key_type: 'rsa',
      serial_number: '11:22:33:44:55:66',
    })
    expect(issued.serial_number).toBe('11:22:33:44:55:66')
    expect(issued.expiration).toBe(1765436400)

    expect(
      pkiIssueDataSchema.safeParse({
        certificate: 'pem',
        serial_number: '11:22',
      }).success,
    ).toBe(false)
  })

  test('dbCredsDataSchema parses username/password and rejects incomplete objects', () => {
    const creds = dbCredsDataSchema.parse({
      username: 'v-token-app-readonly-abc123',
      password: 'generated-strong-password',
    })
    expect(creds.username).toBe('v-token-app-readonly-abc123')
    expect(creds.password).toBe('generated-strong-password')

    expect(dbCredsDataSchema.safeParse({ username: 'only-user' }).success).toBe(false)
  })

  test('baoErrorPayloadSchema and baoResponseSchema parse errors and envelope wrappers', () => {
    expect(baoErrorPayloadSchema.parse({ errors: ['permission denied'] })).toEqual({
      errors: ['permission denied'],
    })
    expect(baoErrorPayloadSchema.parse({})).toEqual({ errors: [] })

    const envelopeSchema = baoResponseSchema(dbCredsDataSchema)
    const wrapped = envelopeSchema.parse({
      request_id: 'req-1',
      lease_id: 'database/creds/app-readonly/xyz',
      renewable: true,
      lease_duration: 3600,
      data: { username: 'u', password: 'p' },
      warnings: null,
      auth: null,
    })
    expect(wrapped.lease_id).toBe('database/creds/app-readonly/xyz')
    expect(wrapped.data?.username).toBe('u')
  })
})
