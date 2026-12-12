import { describe, expect, test } from 'bun:test'
import {
  buildEnvCapabilityPaths,
  buildEnvSubPath,
  buildEnvWritePayload,
  buildMatrixRows,
  countStagedChanges,
  extractAppMetadata,
  isProductionEnv,
  mergeStagedChanges,
  normalizeSecretData,
  parseEnvCapabilities,
  setStagedCellValue,
  type StagedChanges,
} from './matrix-builder'
import type { KvMetadata } from '@/lib/openbao/schemas'

describe('matrix-builder', () => {
  test('identifies production env names', () => {
    expect(isProductionEnv('production')).toBe(true)
    expect(isProductionEnv('PROD')).toBe(true)
    expect(isProductionEnv('staging')).toBe(false)
    expect(isProductionEnv('development')).toBe(false)
  })

  test('builds normalized subpaths and capability paths', () => {
    expect(buildEnvSubPath('/payments-api/', '/staging/')).toBe('payments-api/staging')
    expect(buildEnvCapabilityPaths('/secret/', 'payments-api', 'production')).toEqual({
      dataPath: 'secret/data/payments-api/production',
      metadataPath: 'secret/metadata/payments-api/production',
    })
  })

  test('parses capabilities for root, developer, and denied paths', () => {
    const capsMap: Record<string, string[]> = {
      'secret/data/payments-api/development': ['create', 'read', 'update', 'delete'],
      'secret/metadata/payments-api/development': ['read', 'update', 'list'],
      'secret/data/payments-api/production': ['read'],
      'secret/metadata/payments-api/production': ['deny'],
    }

    expect(parseEnvCapabilities(capsMap, 'secret', 'payments-api', 'development')).toEqual({
      canRead: true,
      canWrite: true,
      canWriteMeta: true,
      canDelete: true,
    })

    expect(parseEnvCapabilities(capsMap, 'secret', 'payments-api', 'production')).toEqual({
      canRead: true,
      canWrite: false,
      canWriteMeta: false,
      canDelete: false,
    })

    expect(
      parseEnvCapabilities(
        { 'secret/data/app/prod': ['root'], 'secret/metadata/app/prod': ['root'] },
        'secret',
        'app',
        'prod',
      ),
    ).toEqual({
      canRead: true,
      canWrite: true,
      canWriteMeta: true,
      canDelete: true,
    })
  })

  test('normalizes mixed KV data values into strings', () => {
    expect(
      normalizeSecretData({
        STR: 'abc',
        NUM: 42,
        BOOL: true,
        OBJ: { a: 1 },
        NIL: null,
        UNDEF: undefined,
      }),
    ).toEqual({
      STR: 'abc',
      NUM: '42',
      BOOL: 'true',
      OBJ: '{"a":1}',
    })
  })

  test('builds joined matrix rows with diff status, metadata, and staged overlay', () => {
    const metadataByEnv: Record<string, KvMetadata | null> = {
      development: {
        cas_required: false,
        current_version: 3,
        max_versions: 10,
        oldest_version: 1,
        versions: {},
        custom_metadata: {
          'ui.owner': 'payments-team',
          'ui.tags': 'pci,billing',
          'ui.desc': 'Payments service',
          'ui.m.API_KEY': JSON.stringify({ d: 'External API key', t: ['auth'], v: 'string' }),
        },
      },
      production: {
        cas_required: false,
        current_version: 2,
        max_versions: 10,
        oldest_version: 1,
        versions: {},
        custom_metadata: null,
      },
    }

    const secretsByEnv = {
      development: {
        API_KEY: 'sk_test_123',
        DEBUG: 'true',
        DEV_ONLY: 'yes',
      },
      production: {
        API_KEY: 'sk_live_999',
        DEBUG: 'true',
      },
    }

    const staged: StagedChanges = {
      production: {
        DEV_ONLY: 'promoted',
        DEBUG: null,
      },
    }

    const rows = buildMatrixRows({
      environments: ['development', 'production'],
      secretsByEnv,
      versionsByEnv: { development: 3, production: 2 },
      metadataByEnv,
      staged,
    })

    const apiKeyRow = rows.find((r) => r.key === 'API_KEY')
    const debugRow = rows.find((r) => r.key === 'DEBUG')
    const devOnlyRow = rows.find((r) => r.key === 'DEV_ONLY')

    expect(apiKeyRow?.diffStatus).toBe('differs')
    expect(apiKeyRow?.description).toBe('External API key')
    expect(apiKeyRow?.tags).toEqual(['auth'])

    expect(debugRow?.valueType).toBe('boolean')
    expect(debugRow?.diffStatus).toBe('missing')
    expect(debugRow?.cells.production?.isDeleted).toBe(true)
    expect(debugRow?.cells.production?.isDirty).toBe(true)
    expect(debugRow?.cells.production?.effectiveValue).toBeUndefined()

    expect(devOnlyRow?.diffStatus).toBe('differs')
    expect(devOnlyRow?.cells.production?.effectiveValue).toBe('promoted')
    expect(devOnlyRow?.cells.production?.isDirty).toBe(true)

    const appMeta = extractAppMetadata(['development', 'production'], metadataByEnv)
    expect(appMeta).toEqual({
      owner: 'payments-team',
      description: 'Payments service',
      tags: ['pci', 'billing'],
      shared: [],
    })
  })

  test('merges virtually inherited shared bundle keys, local overrides, and revert-to-shared', () => {
    const rows = buildMatrixRows({
      environments: ['development', 'production'],
      secretsByEnv: {
        development: { APP_ONLY: 'dev', DWH_HOST: 'localhost' },
        production: { APP_ONLY: 'prod' },
      },
      versionsByEnv: { development: 1, production: 1 },
      metadataByEnv: {},
      staged: {
        development: { DWH_HOST: null },
      },
      sharedByEnv: {
        development: {
          DWH_HOST: { bundle: 'dwh', value: 'dwh-dev.internal', description: 'Warehouse host' },
          DWH_PORT: { bundle: 'dwh', value: '5432' },
        },
        production: {
          DWH_HOST: { bundle: 'dwh', value: 'dwh-prod.internal', description: 'Warehouse host' },
          DWH_PORT: { bundle: 'dwh', value: '5432' },
        },
      },
    })

    const dwhPort = rows.find((r) => r.key === 'DWH_PORT')
    expect(dwhPort?.sharedBundle).toBe('dwh')
    expect(dwhPort?.isInheritedOnly).toBe(true)
    expect(dwhPort?.cells.development?.inheritedFrom).toBe('dwh')
    expect(dwhPort?.cells.development?.effectiveValue).toBe('5432')
    expect(dwhPort?.cells.production?.inheritedFrom).toBe('dwh')

    const dwhHost = rows.find((r) => r.key === 'DWH_HOST')
    expect(dwhHost?.description).toBe('Warehouse host')
    // Staged null on an overridden key reverts to the shared value (not marked deleted!)
    expect(dwhHost?.cells.development?.isDirty).toBe(true)
    expect(dwhHost?.cells.development?.isDeleted).toBe(false)
    expect(dwhHost?.cells.development?.effectiveValue).toBe('dwh-dev.internal')
    expect(dwhHost?.cells.production?.inheritedFrom).toBe('dwh')
    expect(dwhHost?.cells.production?.effectiveValue).toBe('dwh-prod.internal')
  })

  test('staged changeset mutation helpers and CAS write payload builder', () => {
    const secretsByEnv = {
      development: { A: '1', B: '2' },
      production: { A: '1', B: '2' },
    }

    let staged: StagedChanges = {}
    staged = setStagedCellValue(staged, 'development', 'A', '10', '1')
    // No-op revert clears key & env
    expect(setStagedCellValue(staged, 'development', 'A', '1', '1')).toEqual({})

    staged = mergeStagedChanges(
      staged,
      {
        production: { B: null, C: '3' },
      },
      secretsByEnv,
    )

    expect(countStagedChanges(staged)).toEqual({
      totalEdits: 3,
      envCount: 2,
      touchesProduction: true,
    })

    expect(buildEnvWritePayload(secretsByEnv.production, staged.production)).toEqual({
      A: '1',
      C: '3',
    })
  })
})
