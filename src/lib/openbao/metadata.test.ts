import { describe, expect, test } from 'bun:test'
import {
  OPENBAO_MAX_METADATA_KEYS,
  OPENBAO_MAX_METADATA_VALUE_BYTES,
  inferSecretValueType,
  parseCustomMetadata,
  serializeCustomMetadata,
  type AppUiMetadata,
  type KeyUiMetadata,
} from './metadata'

describe('inferSecretValueType', () => {
  test('infers boolean values including trimmed whitespace', () => {
    expect(inferSecretValueType('true')).toBe('boolean')
    expect(inferSecretValueType('false')).toBe('boolean')
    expect(inferSecretValueType('  true  ')).toBe('boolean')
    expect(inferSecretValueType('FALSE')).toBe('string')
  })

  test('infers multiline values before url or json', () => {
    expect(
      inferSecretValueType(
        '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAtest\n-----END PUBLIC KEY-----',
      ),
    ).toBe('multiline')
    expect(inferSecretValueType('{\n  "a": 1\n}')).toBe('multiline')
    expect(inferSecretValueType('https://example.com\nhttps://example.org')).toBe('multiline')
  })

  test('infers http and https URLs', () => {
    expect(inferSecretValueType('https://app.company.com/callback?ok=1')).toBe('url')
    expect(inferSecretValueType('  http://localhost:8200  ')).toBe('url')
    expect(inferSecretValueType('HTTPS://UPPER.EXAMPLE.DEV')).toBe('url')
    expect(inferSecretValueType('postgres://user:pass@localhost:5432/appdb')).toBe('string')
  })

  test('infers valid single-line JSON objects and arrays and falls back on malformed JSON', () => {
    expect(inferSecretValueType('{"instant_payouts":true,"tax_v2":false}')).toBe('json')
    expect(inferSecretValueType('  ["us-east-1", "eu-west-1"]  ')).toBe('json')
    expect(inferSecretValueType('{not valid json}')).toBe('string')
    expect(inferSecretValueType('[1, 2, ]')).toBe('string')
  })

  test('defaults plain values to string', () => {
    expect(inferSecretValueType('sk_live_123456')).toBe('string')
    expect(inferSecretValueType('3500')).toBe('string')
    expect(inferSecretValueType('')).toBe('string')
  })
})

describe('parseCustomMetadata & serializeCustomMetadata', () => {
  test('handles null or undefined raw metadata gracefully', () => {
    const fromNull = parseCustomMetadata(null)
    expect(fromNull).toEqual({
      app: { owner: '', description: '', tags: [], shared: [] },
      keys: {},
      unmanaged: {},
      totalKeys: 0,
      maxKeys: OPENBAO_MAX_METADATA_KEYS,
      oversizedKeys: [],
    })

    const fromUndefined = parseCustomMetadata(undefined)
    expect(fromUndefined.totalKeys).toBe(0)
    expect(fromUndefined.maxKeys).toBe(64)
  })

  test('round-trips app metadata, key metadata, and preserves unmanaged keys', () => {
    const initialRaw: Record<string, string> = {
      'ui.owner': 'payments-platform',
      'ui.desc': 'Core Stripe & ledger settlement service',
      'ui.tags': 'pci, billing, tier-1',
      'ui.shared': 'dwh, infra',
      'ui.m.FEATURE_FLAGS': JSON.stringify({
        d: 'Rollout switches JSON',
        t: ['flags', 'rollout'],
        v: 'json',
      }),
      'ui.m.DATABASE_URL': JSON.stringify({
        d: 'Primary Postgres DSN',
        t: ['db'],
        v: 'string',
      }),
      'ui.m.MALFORMED_KEY': '{not-valid-json',
      'terraform.managed': 'true',
      'team.cost_center': 'CC-4021',
    }

    const parsed = parseCustomMetadata(initialRaw)
    expect(parsed.app).toEqual({
      owner: 'payments-platform',
      description: 'Core Stripe & ledger settlement service',
      tags: ['pci', 'billing', 'tier-1'],
      shared: ['dwh', 'infra'],
    })
    expect(parsed.keys['FEATURE_FLAGS']).toEqual({
      description: 'Rollout switches JSON',
      tags: ['flags', 'rollout'],
      valueType: 'json',
    })
    expect(parsed.keys['DATABASE_URL']).toEqual({
      description: 'Primary Postgres DSN',
      tags: ['db'],
      valueType: 'string',
    })
    expect(parsed.unmanaged).toEqual({
      'ui.m.MALFORMED_KEY': '{not-valid-json',
      'terraform.managed': 'true',
      'team.cost_center': 'CC-4021',
    })
    expect(parsed.totalKeys).toBe(9)
    expect(parsed.oversizedKeys).toEqual([])

    const serialized = serializeCustomMetadata({
      app: parsed.app,
      keys: parsed.keys,
      unmanaged: parsed.unmanaged,
    })

    expect(serialized.totalKeys).toBe(9)
    expect(serialized.customMetadata['ui.shared']).toBe('dwh,infra')
    expect(serialized.maxKeys).toBe(OPENBAO_MAX_METADATA_KEYS)
    expect(serialized.exceedsKeyLimit).toBe(false)
    expect(serialized.oversizedKeys).toEqual([])

    // Compact serialization omits default valueType === 'string'
    expect(serialized.customMetadata['ui.m.DATABASE_URL']).toBe(
      JSON.stringify({ d: 'Primary Postgres DSN', t: ['db'] }),
    )
    expect(serialized.customMetadata['terraform.managed']).toBe('true')
    expect(serialized.customMetadata['team.cost_center']).toBe('CC-4021')
    expect(serialized.customMetadata['ui.m.MALFORMED_KEY']).toBe('{not-valid-json')

    const reparsed = parseCustomMetadata(serialized.customMetadata)
    expect(reparsed.app).toEqual(parsed.app)
    expect(reparsed.unmanaged).toEqual(parsed.unmanaged)
    expect(reparsed.keys['FEATURE_FLAGS']).toEqual(parsed.keys['FEATURE_FLAGS'])
    expect(reparsed.keys['DATABASE_URL']).toEqual({
      description: 'Primary Postgres DSN',
      tags: ['db'],
      valueType: undefined,
    })
  })

  test('omits empty app fields and empty key entries during serialization', () => {
    const serialized = serializeCustomMetadata({
      app: { owner: '   ', description: '', tags: [' ', ''] },
      keys: {
        EMPTY_KEY: { description: '  ', tags: [], valueType: 'string' },
        TYPED_KEY: { description: '', tags: [], valueType: 'boolean' },
      },
      unmanaged: {
        'ui.owner': 'stale-owner',
        'ui.m.EMPTY_KEY': '{"d":"stale"}',
        external: 'keep-me',
      },
    })

    expect(serialized.customMetadata).toEqual({
      external: 'keep-me',
      'ui.m.TYPED_KEY': JSON.stringify({ v: 'boolean' }),
    })
    expect(serialized.totalKeys).toBe(2)
    expect(serialized.exceedsKeyLimit).toBe(false)
  })

  test('detects exceedsKeyLimit when totalKeys exceeds 64', () => {
    const app: AppUiMetadata = { owner: 'sre', description: 'desc', tags: ['prod'] }
    const keysAtLimit: Record<string, KeyUiMetadata> = {}
    // 3 app keys + 61 secret keys = 64 total keys (at limit, not exceeding)
    for (let i = 1; i <= 61; i++) {
      keysAtLimit[`KEY_${i}`] = { description: `Secret ${i}`, tags: [] }
    }

    const atLimit = serializeCustomMetadata({ app, keys: keysAtLimit })
    expect(atLimit.totalKeys).toBe(OPENBAO_MAX_METADATA_KEYS)
    expect(atLimit.exceedsKeyLimit).toBe(false)

    const overLimit = serializeCustomMetadata({
      app,
      keys: keysAtLimit,
      unmanaged: { EXTRA_KEY: 'overflow' },
    })
    expect(overLimit.totalKeys).toBe(OPENBAO_MAX_METADATA_KEYS + 1)
    expect(overLimit.exceedsKeyLimit).toBe(true)
  })

  test('detects oversizedKeys exceeding 512 UTF-8 bytes including multi-byte UTF-8', () => {
    const ascii512 = 'a'.repeat(OPENBAO_MAX_METADATA_VALUE_BYTES)
    const ascii513 = 'a'.repeat(OPENBAO_MAX_METADATA_VALUE_BYTES + 1)
    // 130 4-byte emoji characters = 260 UTF-16 code units (<=512 chars), but 520 UTF-8 bytes (>512 bytes)
    const multiByte520 = '🔐'.repeat(130)

    const parsed = parseCustomMetadata({
      exact_ascii: ascii512,
      too_long_ascii: ascii513,
      too_long_utf8: multiByte520,
    })
    expect(parsed.oversizedKeys).toEqual(['too_long_ascii', 'too_long_utf8'])

    const serialized = serializeCustomMetadata({
      app: {
        owner: multiByte520,
        description: ascii513,
        tags: [],
      },
      keys: {
        BIG_DESC: {
          description: 'x'.repeat(500),
          tags: ['t1', 't2'],
          valueType: 'multiline',
        },
      },
      unmanaged: {
        exact_ascii: ascii512,
        too_long_ascii: ascii513,
      },
    })

    expect(serialized.oversizedKeys).toContain('ui.owner')
    expect(serialized.oversizedKeys).toContain('ui.desc')
    expect(serialized.oversizedKeys).toContain('ui.m.BIG_DESC')
    expect(serialized.oversizedKeys).toContain('too_long_ascii')
    expect(serialized.oversizedKeys).not.toContain('exact_ascii')
  })
})
