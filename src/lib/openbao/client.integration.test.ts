import { afterAll, describe, expect, test } from 'bun:test'
import { OpenBaoClient, OpenBaoError, decodeUtf8Base64, encodeUtf8Base64 } from './client'

const BAO_URL = (process.env.OPENBAO_URL ?? 'http://127.0.0.1:8200').replace(/\/$/, '')
const ROOT_TOKEN = process.env.OPENBAO_TOKEN ?? 'dev-root-token'

const rootClient = new OpenBaoClient({
  baseUrl: BAO_URL,
  token: ROOT_TOKEN,
})

const createdKvPaths: string[] = []

afterAll(async () => {
  for (const path of createdKvPaths) {
    try {
      await rootClient.deleteKvMetadata('secret', path)
    } catch {
      // ignore if already removed
    }
  }
})

describe('OpenBaoClient live integration', () => {
  test('health() reports initialized=true and sealed=false', async () => {
    const health = await rootClient.health()
    expect(health.initialized).toBe(true)
    expect(health.sealed).toBe(false)
    expect(health.version.length).toBeGreaterThan(0)
  })

  test('lookupSelf() and uiMounts() return token info and expected seeded mounts', async () => {
    const self = await rootClient.lookupSelf()
    expect(self.policies).toContain('root')
    expect(self.display_name.length).toBeGreaterThan(0)

    const mounts = await rootClient.uiMounts()
    expect(mounts.secret['secret/']?.type).toBe('kv')
    expect(mounts.secret['transit/']?.type).toBe('transit')
    expect(mounts.secret['pki/']?.type).toBe('pki')
    expect(mounts.secret['database/']?.type).toBe('database')
  })

  test('KV v2 reads seeded payments-api secrets and enforces CAS conflicts with clean teardown', async () => {
    const envs = await rootClient.listKvKeys('secret', 'payments-api')
    expect(envs).toContain('development')
    expect(envs).toContain('staging')
    expect(envs).toContain('production')

    const devSecret = await rootClient.readKvSecret('secret', 'payments-api/development')
    expect(devSecret.metadata.version).toBeGreaterThanOrEqual(3)
    expect(devSecret.data?.['DATABASE_URL']).toBe(
      'postgres://bao_admin:dev_local@localhost:5439/payments_dev',
    )

    const devMeta = await rootClient.readKvMetadata('secret', 'payments-api/development')
    expect(devMeta).not.toBeNull()
    expect(devMeta?.current_version).toBeGreaterThanOrEqual(3)
    expect(devMeta?.custom_metadata?.['ui.owner']).toBe('payments-platform')

    const tempPath = `integration-tests/cas-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    createdKvPaths.push(tempPath)

    try {
      const v1 = await rootClient.writeKvSecret({
        mount: 'secret',
        path: tempPath,
        data: { KEY_A: 'initial' },
        cas: 0,
      })
      expect(v1.version).toBe(1)

      const v2 = await rootClient.writeKvSecret({
        mount: 'secret',
        path: tempPath,
        data: { KEY_A: 'updated', KEY_B: 'second' },
        cas: 1,
      })
      expect(v2.version).toBe(2)

      // Attempt write with stale CAS version (cas: 0 on existing path)
      let casErr: unknown = null
      try {
        await rootClient.writeKvSecret({
          mount: 'secret',
          path: tempPath,
          data: { KEY_A: 'conflict' },
          cas: 0,
        })
      } catch (err) {
        casErr = err
      }

      expect(casErr).toBeInstanceOf(OpenBaoError)
      if (casErr instanceof OpenBaoError) {
        expect(casErr.isCasConflict).toBe(true)
        expect(casErr.status).toBe(400)
      }

      // Attempt write with stale version (cas: 1 when current is 2)
      let staleErr: unknown = null
      try {
        await rootClient.writeKvSecret({
          mount: 'secret',
          path: tempPath,
          data: { KEY_A: 'stale-conflict' },
          cas: 1,
        })
      } catch (err) {
        staleErr = err
      }

      expect(staleErr).toBeInstanceOf(OpenBaoError)
      if (staleErr instanceof OpenBaoError) {
        expect(staleErr.isCasConflict).toBe(true)
      }
    } finally {
      await rootClient.deleteKvMetadata('secret', tempPath)
      const afterDelete = await rootClient.readKvMetadata('secret', tempPath)
      expect(afterDelete).toBeNull()
    }
  })

  test('capabilitiesSelf() verifies root capabilities and scoped developer-standard token permissions', async () => {
    const devPath = 'secret/data/payments-api/development'
    const prodPath = 'secret/data/payments-api/production'

    const rootCaps = await rootClient.capabilitiesSelf([devPath, prodPath])
    expect(rootCaps[devPath]).toBeDefined()
    expect(rootCaps[prodPath]).toBeDefined()
    expect(
      rootCaps[devPath]?.includes('root') ||
        (rootCaps[devPath]?.includes('create') && rootCaps[devPath]?.includes('update')),
    ).toBe(true)

    // Mint a temporary developer-standard token
    const createRes = await fetch(`${BAO_URL}/v1/auth/token/create`, {
      method: 'POST',
      headers: {
        'X-Vault-Token': ROOT_TOKEN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        display_name: 'integration-test-dev',
        policies: ['developer-standard'],
        ttl: '5m',
        renewable: false,
      }),
    })
    expect(createRes.status).toBe(200)
    const createJson = (await createRes.json()) as {
      auth?: { client_token?: string }
    }
    const devToken = createJson.auth?.client_token
    expect(typeof devToken).toBe('string')
    expect(devToken && devToken.length > 0).toBe(true)

    const devClient = new OpenBaoClient({
      baseUrl: BAO_URL,
      token: devToken,
    })

    try {
      const devCaps = await devClient.capabilitiesSelf([devPath, prodPath])
      const devEnvCaps = devCaps[devPath] ?? []
      const prodEnvCaps = devCaps[prodPath] ?? []

      expect(devEnvCaps).toContain('read')
      expect(devEnvCaps).toContain('create')
      expect(devEnvCaps).toContain('update')

      expect(prodEnvCaps).toEqual(['read'])
    } finally {
      await devClient.revokeSelf()
    }
  })

  test('Transit engine encrypts/decrypts with app-pii and signs/verifies with jwt-signing', async () => {
    const keys = await rootClient.listTransitKeys('transit')
    expect(keys).toContain('app-pii')
    expect(keys).toContain('jwt-signing')

    // Encrypt -> Decrypt round-trip with app-pii (aes256-gcm96)
    const secretMessage = 'customer-ssn: 123-45-6789 🔐'
    const plaintextB64 = encodeUtf8Base64(secretMessage)

    const encrypted = await rootClient.transitEncrypt('transit', 'app-pii', plaintextB64)
    expect(encrypted.ciphertext.startsWith('vault:v')).toBe(true)

    const decrypted = await rootClient.transitDecrypt('transit', 'app-pii', encrypted.ciphertext)
    expect(decodeUtf8Base64(decrypted.plaintext)).toBe(secretMessage)

    // Sign -> Verify round-trip with jwt-signing (ed25519)
    const payloadB64 = encodeUtf8Base64(JSON.stringify({ sub: 'user_42', scope: 'payments:write' }))
    const signed = await rootClient.transitSign('transit', 'jwt-signing', payloadB64)
    expect(signed.signature.startsWith('vault:v')).toBe(true)

    const valid = await rootClient.transitVerify(
      'transit',
      'jwt-signing',
      payloadB64,
      signed.signature,
    )
    expect(valid).toBe(true)

    const tamperedB64 = encodeUtf8Base64(JSON.stringify({ sub: 'user_42', scope: 'admin' }))
    const invalid = await rootClient.transitVerify(
      'transit',
      'jwt-signing',
      tamperedB64,
      signed.signature,
    )
    expect(invalid).toBe(false)
  })

  test('PKI engine lists roles, issues a cert on internal-services, and reads it by serial', async () => {
    const roles = await rootClient.listPkiRoles('pki')
    expect(roles).toContain('internal-services')
    expect(roles).toContain('edge-tls')

    const issued = await rootClient.issuePkiCert({
      mount: 'pki',
      role: 'internal-services',
      commonName: 'test-e2e.internal.local',
      ttl: '1h',
    })
    expect(issued.serial_number.length).toBeGreaterThan(0)
    expect(issued.certificate).toContain('-----BEGIN CERTIFICATE-----')
    expect(issued.private_key).toContain('-----BEGIN')
    expect(issued.expiration).toBeGreaterThan(Math.floor(Date.now() / 1000))

    const fetched = await rootClient.readPkiCert('pki', issued.serial_number)
    expect(fetched.certificate).toBe(issued.certificate)
    expect(fetched.revocation_time).toBe(0)
  })

  test('Database engine lists roles, generates dynamic creds, renews lease, and revokes lease', async () => {
    const roles = await rootClient.listDbRoles('database')
    expect(roles).toContain('app-readonly')
    expect(roles).toContain('app-readwrite')

    const creds = await rootClient.generateDbCreds('database', 'app-readonly')
    expect(creds.username.length).toBeGreaterThan(0)
    expect(creds.password.length).toBeGreaterThan(0)
    expect(creds.leaseId.startsWith('database/creds/app-readonly/')).toBe(true)
    expect(creds.leaseDuration).toBeGreaterThan(0)
    expect(creds.renewable).toBe(true)

    try {
      const renewed = await rootClient.renewLease(creds.leaseId, 1800)
      expect(renewed.leaseId).toBe(creds.leaseId)
      expect(renewed.leaseDuration).toBeGreaterThan(0)
      expect(renewed.renewable).toBe(true)
    } finally {
      await rootClient.revokeLease(creds.leaseId)
    }
  })

  test('loginUserpass() authenticates seeded engineer user and cleans up via revokeSelf', async () => {
    const anonClient = new OpenBaoClient({ baseUrl: BAO_URL })
    const auth = await anonClient.loginUserpass({
      mount: 'userpass',
      username: 'engineer',
      password: 'openbao-dev',
    })

    expect(auth.client_token.length).toBeGreaterThan(0)
    expect(auth.policies).toContain('developer-standard')
    expect(auth.metadata?.username).toBe('engineer')

    const userClient = new OpenBaoClient({
      baseUrl: BAO_URL,
      token: auth.client_token,
    })

    try {
      const self = await userClient.lookupSelf()
      expect(self.policies).toContain('developer-standard')

      // Verify developer-standard can read shared/dwh across environments and prod payments-api
      const sharedDwh = await userClient.readKvSecret('secret', 'shared/dwh/production')
      expect(sharedDwh?.data?.['DWH_HOST']).toBe('dwh-prod.internal.local')
    } finally {
      await userClient.revokeSelf()
    }
  })

  test('wrapSecret() -> lookupWrappedToken() -> unwrapSecret() round-trips once and consumes token', async () => {
    const wrapped = await rootClient.wrapSecret({
      data: { SHARE_KEY: 'one-time-value-123' },
      ttl: '5m',
    })
    expect(wrapped.token.length).toBeGreaterThan(0)

    const anonClient = new OpenBaoClient({ baseUrl: BAO_URL })
    const info = await anonClient.lookupWrappedToken(wrapped.token)
    expect(info.creationTtl).toBeGreaterThan(0)

    const payload = await anonClient.unwrapSecret(wrapped.token)
    expect(payload).toEqual({ SHARE_KEY: 'one-time-value-123' })

    // Second unwrap must fail because token is single-use
    let failedSecondUnwrap = false
    try {
      await anonClient.unwrapSecret(wrapped.token)
    } catch (err) {
      failedSecondUnwrap = err instanceof OpenBaoError
    }
    expect(failedSecondUnwrap).toBe(true)
  })
})
