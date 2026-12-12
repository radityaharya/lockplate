import { describe, expect, test } from 'bun:test'
import type { KvMetadata } from '@/lib/openbao/schemas'
import { buildActivityTimeline } from './activity-drawer'
import { analyzeMatrixHealth } from './health-scanner-drawer'
import { buildMatrixRows } from './matrix-builder'
import { SYMBOL_CHARS, estimateEntropyBits, generateCryptoSecret } from './secret-generator-popover'

describe('generateCryptoSecret & estimateEntropyBits', () => {
  test('generates 64 hex chars (256 bits) for hex32 preset', () => {
    const a = generateCryptoSecret({ preset: 'hex32' })
    const b = generateCryptoSecret({ preset: 'hex32' })

    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(b).toMatch(/^[0-9a-f]{64}$/)
    expect(a).not.toBe(b)
    expect(estimateEntropyBits({ preset: 'hex32' })).toBe(256)
  })

  test('generates URL-safe base64 without padding for base64url preset', () => {
    const token = generateCryptoSecret({ preset: 'base64url' })
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(estimateEntropyBits({ preset: 'base64url' })).toBe(256)
  })

  test('generates sk_live_ prefixed 32-char alphanumeric tokens for api_key preset', () => {
    const apiKey = generateCryptoSecret({ preset: 'api_key' })
    expect(apiKey).toMatch(/^sk_live_[A-Za-z0-9]{32}$/)
    expect(estimateEntropyBits({ preset: 'api_key' })).toBeGreaterThanOrEqual(190)
  })

  test('generates valid RFC 4122 UUID v4 strings', () => {
    const uuid = generateCryptoSecret({ preset: 'uuid' })
    expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
    expect(estimateEntropyBits({ preset: 'uuid' })).toBe(122)
  })

  test('enforces requested password length and all enabled character classes', () => {
    const password = generateCryptoSecret({
      preset: 'password',
      length: 24,
      uppercase: true,
      lowercase: true,
      digits: true,
      symbols: true,
    })

    expect(password.length).toBe(24)
    expect(/[A-Z]/.test(password)).toBe(true)
    expect(/[a-z]/.test(password)).toBe(true)
    expect(/[0-9]/.test(password)).toBe(true)
    expect([...password].some((ch) => SYMBOL_CHARS.includes(ch))).toBe(true)
    expect(
      estimateEntropyBits({
        preset: 'password',
        length: 24,
        uppercase: true,
        lowercase: true,
        digits: true,
        symbols: true,
      }),
    ).toBeGreaterThan(140)
  })
})

describe('analyzeMatrixHealth', () => {
  test('detects reuse, missing_prod, weak_secret, hygiene while ignoring booleans and certs', () => {
    const environments = ['development', 'staging', 'production']
    const rows = buildMatrixRows({
      environments,
      secretsByEnv: {
        development: {
          STRIPE_KEY: 'sk_live_reused_secret_value_123',
          ONLY_IN_NONPROD: 'dev-only-value-long-enough',
          DEBUG: 'false',
          PUBLIC_CERT: '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----',
          TRAIL_SPACE: 'some_value_with_space   ',
        },
        staging: {
          STRIPE_KEY: 'sk_live_reused_secret_value_123',
          ONLY_IN_NONPROD: 'staging-only-value-long',
          JWT_SIGNING_SECRET: '123456',
          DEBUG: 'false',
          PUBLIC_CERT: '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----',
        },
        production: {
          STRIPE_KEY: 'sk_live_reused_secret_value_123',
          JWT_SIGNING_SECRET: 'secret',
          DEBUG: 'false',
          PUBLIC_CERT: '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----',
          BAD_JSON_CONFIG: '{broken json',
        },
      },
      versionsByEnv: { development: 1, staging: 1, production: 1 },
      metadataByEnv: {
        production: {
          current_version: 1,
          oldest_version: 1,
          max_versions: 10,
          cas_required: true,
          delete_version_after: '0s',
          created_time: '2026-01-01T00:00:00Z',
          updated_time: '2026-01-01T00:00:00Z',
          custom_metadata: {
            'ui.m.BAD_JSON_CONFIG': JSON.stringify({ v: 'json' }),
          },
          versions: {},
        },
      },
      staged: {},
    })

    const analysis = analyzeMatrixHealth(environments, rows)

    expect(analysis.counts.critical).toBe(1)
    expect(analysis.findings.some((f) => f.category === 'reuse' && f.key === 'STRIPE_KEY')).toBe(
      true,
    )
    expect(
      analysis.findings.some((f) => f.category === 'missing_prod' && f.key === 'ONLY_IN_NONPROD'),
    ).toBe(true)
    expect(
      analysis.findings.some((f) => f.category === 'weak_secret' && f.key === 'JWT_SIGNING_SECRET'),
    ).toBe(true)
    expect(analysis.findings.some((f) => f.category === 'hygiene' && f.key === 'TRAIL_SPACE')).toBe(
      true,
    )
    expect(
      analysis.findings.some((f) => f.category === 'hygiene' && f.key === 'BAD_JSON_CONFIG'),
    ).toBe(true)

    expect(analysis.findings.some((f) => f.key === 'DEBUG' || f.key === 'PUBLIC_CERT')).toBe(false)
    expect(analysis.score).toBeGreaterThanOrEqual(0)
    expect(analysis.score).toBeLessThan(100)
  })

  test('scores 100 with zero findings when all environments have strong isolated secrets', () => {
    const environments = ['development', 'production']
    const rows = buildMatrixRows({
      environments,
      secretsByEnv: {
        development: {
          API_TOKEN: 'dev_8f2a9c4b1e7d6033a1b2c3d4e5f6',
          FEATURE_FLAG: 'true',
        },
        production: {
          API_TOKEN: 'prod_91e0b7f3d5a24c88f1e2d3c4b5a6',
          FEATURE_FLAG: 'false',
        },
      },
      versionsByEnv: { development: 1, production: 1 },
      metadataByEnv: {},
      staged: {},
    })

    const analysis = analyzeMatrixHealth(environments, rows)
    expect(analysis.score).toBe(100)
    expect(analysis.findings).toHaveLength(0)
  })
})

describe('buildActivityTimeline', () => {
  test('aggregates versions across environments sorted reverse-chronologically', () => {
    const devMeta: KvMetadata = {
      current_version: 2,
      oldest_version: 1,
      max_versions: 10,
      cas_required: false,
      delete_version_after: '0s',
      created_time: '2026-01-01T00:00:00Z',
      updated_time: '2026-01-03T12:00:00Z',
      custom_metadata: null,
      versions: {
        '1': {
          created_time: '2026-01-01T00:00:00Z',
          deletion_time: '2026-01-02T00:00:00Z',
          destroyed: false,
        },
        '2': {
          created_time: '2026-01-03T12:00:00Z',
          deletion_time: '',
          destroyed: false,
        },
      },
    }

    const prodMeta: KvMetadata = {
      current_version: 1,
      oldest_version: 1,
      max_versions: 10,
      cas_required: true,
      delete_version_after: '0s',
      created_time: '2026-01-02T15:00:00Z',
      updated_time: '2026-01-02T15:00:00Z',
      custom_metadata: null,
      versions: {
        '1': {
          created_time: '2026-01-02T15:00:00Z',
          deletion_time: '',
          destroyed: false,
        },
      },
    }

    const timeline = buildActivityTimeline(['development', 'production'], {
      development: devMeta,
      production: prodMeta,
    })

    expect(timeline.map((e) => e.id)).toEqual(['development:v2', 'production:v1', 'development:v1'])
    expect(timeline[0]?.isCurrent).toBe(true)
    expect(timeline[1]?.isCurrent).toBe(true)
    expect(timeline[2]?.isDeleted).toBe(true)
    expect(timeline[2]?.isCurrent).toBe(false)
  })
})
