import { seedTargetProblem } from './seed-guard'

const BAO_ADDR = (process.env.OPENBAO_URL ?? 'http://127.0.0.1:8200').replace(/\/$/, '')
const BAO_TOKEN = process.env.OPENBAO_TOKEN ?? 'dev-root-token'

const seedProblem = seedTargetProblem(BAO_ADDR)
if (seedProblem) {
  console.error(seedProblem)
  process.exit(1)
}

interface BaoFetchOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  body?: unknown
  okStatuses?: number[]
}

async function baoFetch<T = Record<string, unknown>>(
  apiPath: string,
  options: BaoFetchOptions = {},
): Promise<{ status: number; data: T }> {
  const { method = 'GET', body, okStatuses = [200, 204] } = options
  const res = await fetch(`${BAO_ADDR}/v1/${apiPath.replace(/^\//, '')}`, {
    method,
    headers: {
      'X-Vault-Token': BAO_TOKEN,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  const text = await res.text()
  const parsed = text ? (JSON.parse(text) as T) : ({} as T)

  if (!okStatuses.includes(res.status)) {
    throw new Error(`OpenBao ${method} /v1/${apiPath} failed (${res.status}): ${text}`)
  }

  return { status: res.status, data: parsed }
}

async function waitForHealth(): Promise<void> {
  for (let attempt = 1; attempt <= 30; attempt++) {
    try {
      const res = await fetch(`${BAO_ADDR}/v1/sys/health`)
      if (res.status === 200) return
    } catch {
      // retry
    }
    await Bun.sleep(500)
  }
  throw new Error(`OpenBao at ${BAO_ADDR} did not become healthy in time`)
}

async function ensureMount(
  path: string,
  type: string,
  options?: Record<string, unknown>,
): Promise<void> {
  const { data } = await baoFetch<Record<string, unknown>>('sys/mounts')
  const normalized = path.endsWith('/') ? path : `${path}/`
  if (normalized in data) {
    return
  }
  await baoFetch(`sys/mounts/${path.replace(/\/$/, '')}`, {
    method: 'POST',
    body: {
      type,
      ...(options ? { options } : {}),
    },
  })
}

async function ensureAuthMethod(path: string, type: string, description: string): Promise<void> {
  const { data } = await baoFetch<Record<string, unknown>>('sys/auth')
  const normalized = path.endsWith('/') ? path : `${path}/`
  if (normalized in data) {
    return
  }
  await baoFetch(`sys/auth/${path.replace(/\/$/, '')}`, {
    method: 'POST',
    body: { type, description },
  })
}

async function writeKvSecretVersions(
  mount: string,
  app: string,
  env: string,
  versions: Array<Record<string, string>>,
  customMetadata: Record<string, string>,
): Promise<void> {
  const metaRes = await baoFetch<{ data?: { current_version?: number } }>(
    `${mount}/metadata/${app}/${env}`,
    { okStatuses: [200, 404] },
  )

  if (metaRes.status === 200 && (metaRes.data.data?.current_version ?? 0) >= versions.length) {
    // Update custom metadata idempotently without spamming extra versions
    await baoFetch(`${mount}/metadata/${app}/${env}`, {
      method: 'POST',
      body: { max_versions: 10, custom_metadata: customMetadata },
    })
    return
  }

  for (const data of versions) {
    await baoFetch(`${mount}/data/${app}/${env}`, {
      method: 'POST',
      body: { data },
    })
  }

  await baoFetch(`${mount}/metadata/${app}/${env}`, {
    method: 'POST',
    body: {
      max_versions: 10,
      custom_metadata: customMetadata,
    },
  })
}

async function seedKvApps(): Promise<void> {
  console.log('→ Configuring KV v2 mount secret/ and seeding 4 applications...')
  await ensureMount('secret', 'kv', { version: '2' })
  await baoFetch('secret/config', {
    method: 'POST',
    body: { max_versions: 10, cas_required: false },
  })

  // 1. payments-api (rich 3-version history + realistic drift + multiline PEM + booleans + JSON)
  await writeKvSecretVersions(
    'secret',
    'payments-api',
    'development',
    [
      {
        DATABASE_URL: 'postgres://bao_admin:dev_local@localhost:5439/payments_dev',
        STRIPE_SECRET_KEY: 'sk_test_51N9xDevInitial0001',
        STRIPE_WEBHOOK_SECRET: 'whsec_dev_initial_001',
        REDIS_URL: 'redis://localhost:6379/1',
        ENABLE_IDEMPOTENCY: 'true',
        DEBUG_BILLING: 'true',
        FEATURE_FLAGS: '{"instant_payouts":true,"ach_debit":true,"tax_v2":false}',
        WEBHOOK_TIMEOUT_MS: '5000',
        LOCAL_DEV_BYPASS_SIGNATURE: 'true',
      },
      {
        DATABASE_URL: 'postgres://bao_admin:dev_local@localhost:5439/payments_dev',
        STRIPE_SECRET_KEY: 'sk_test_51N9xDevRotated0002',
        STRIPE_WEBHOOK_SECRET: 'whsec_dev_rotated_002',
        REDIS_URL: 'redis://localhost:6379/1',
        ENABLE_IDEMPOTENCY: 'true',
        DEBUG_BILLING: 'true',
        FEATURE_FLAGS: '{"instant_payouts":true,"ach_debit":true,"tax_v2":true}',
        WEBHOOK_TIMEOUT_MS: '4500',
        LOCAL_DEV_BYPASS_SIGNATURE: 'true',
      },
      {
        DATABASE_URL: 'postgres://bao_admin:dev_local@localhost:5439/payments_dev',
        STRIPE_SECRET_KEY: 'sk_test_51N9xDevCurrent0003',
        STRIPE_WEBHOOK_SECRET: 'whsec_dev_current_003',
        REDIS_URL: 'redis://localhost:6379/1',
        ENABLE_IDEMPOTENCY: 'true',
        DEBUG_BILLING: 'true',
        FEATURE_FLAGS: '{"instant_payouts":true,"ach_debit":true,"tax_v2":true}',
        WEBHOOK_TIMEOUT_MS: '3500',
        LOCAL_DEV_BYPASS_SIGNATURE: 'true',
        SIGNING_PUBLIC_KEY:
          '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAoX9f4k2P7tQmV0v8nQ2y1hL6w3Z9R0c8a4E5d7F1G2I=\n-----END PUBLIC KEY-----',
      },
    ],
    {
      'ui.owner': 'payments-platform',
      'ui.tags': 'pci,billing,tier-1',
      'ui.desc': 'Core Stripe & ledger settlement service',
      'ui.m.DATABASE_URL': JSON.stringify({ d: 'Primary Postgres DSN', t: ['db'], v: 'string' }),
      'ui.m.STRIPE_SECRET_KEY': JSON.stringify({
        d: 'Stripe API secret key',
        t: ['stripe', 'pci'],
        v: 'string',
      }),
      'ui.m.ENABLE_IDEMPOTENCY': JSON.stringify({
        d: 'Enforce idempotency headers',
        t: ['safety'],
        v: 'boolean',
      }),
      'ui.m.DEBUG_BILLING': JSON.stringify({
        d: 'Verbose ledger trace logs',
        t: ['debug'],
        v: 'boolean',
      }),
      'ui.m.FEATURE_FLAGS': JSON.stringify({ d: 'Rollout switches JSON', t: ['flags'], v: 'json' }),
      'ui.m.SIGNING_PUBLIC_KEY': JSON.stringify({
        d: 'Ed25519 webhook verifier key',
        t: ['crypto'],
        v: 'multiline',
      }),
    },
  )

  await writeKvSecretVersions(
    'secret',
    'payments-api',
    'staging',
    [
      {
        DATABASE_URL: 'postgres://payments_stg:stg_pass_v1@pg-stg.internal:5432/payments',
        STRIPE_SECRET_KEY: 'sk_test_51N9xStagingV1_0001',
        STRIPE_WEBHOOK_SECRET: 'whsec_stg_001',
        REDIS_URL: 'redis://redis-stg.internal:6379/0',
        ENABLE_IDEMPOTENCY: 'true',
        DEBUG_BILLING: 'false',
        FEATURE_FLAGS: '{"instant_payouts":true,"ach_debit":true,"tax_v2":true}',
        WEBHOOK_TIMEOUT_MS: '3500',
      },
      {
        DATABASE_URL:
          'postgres://payments_stg:stg_pass_v2@pg-stg.internal:5432/payments?sslmode=require',
        STRIPE_SECRET_KEY: 'sk_test_51N9xStagingV2_0002',
        STRIPE_WEBHOOK_SECRET: 'whsec_stg_002',
        REDIS_URL: 'redis://redis-stg.internal:6379/0',
        ENABLE_IDEMPOTENCY: 'true',
        DEBUG_BILLING: 'false',
        FEATURE_FLAGS: '{"instant_payouts":true,"ach_debit":true,"tax_v2":true}',
        WEBHOOK_TIMEOUT_MS: '3500',
        SIGNING_PUBLIC_KEY:
          '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAoX9f4k2P7tQmV0v8nQ2y1hL6w3Z9R0c8a4E5d7F1G2I=\n-----END PUBLIC KEY-----',
        AUDIT_STREAM_URL: 'https://audit-stg.internal.local/events',
      },
    ],
    {
      'ui.owner': 'payments-platform',
      'ui.tags': 'pci,billing,tier-1',
      'ui.shared': 'dwh',
    },
  )

  await writeKvSecretVersions(
    'secret',
    'payments-api',
    'production',
    [
      {
        DATABASE_URL:
          'postgres://payments_prod:prod_secret_9a82f1@pg-prod.internal:5432/payments?sslmode=verify-full',
        STRIPE_SECRET_KEY: 'sk_live_51N9xProdV1_9981',
        STRIPE_WEBHOOK_SECRET: 'whsec_live_9981',
        REDIS_URL: 'rediss://redis-prod.internal:6380/0',
        ENABLE_IDEMPOTENCY: 'true',
        DEBUG_BILLING: 'false',
        FEATURE_FLAGS: '{"instant_payouts":true,"ach_debit":false,"tax_v2":false}',
        WEBHOOK_TIMEOUT_MS: '2500',
      },
      {
        DATABASE_URL:
          'postgres://payments_prod:prod_secret_9a82f1@pg-prod.internal:5432/payments?sslmode=verify-full',
        STRIPE_SECRET_KEY: 'sk_live_51N9xProdV2_7742',
        STRIPE_WEBHOOK_SECRET: 'whsec_live_7742',
        REDIS_URL: 'rediss://redis-prod.internal:6380/0',
        ENABLE_IDEMPOTENCY: 'true',
        DEBUG_BILLING: 'false',
        FEATURE_FLAGS: '{"instant_payouts":true,"ach_debit":false,"tax_v2":false}',
        WEBHOOK_TIMEOUT_MS: '3000',
        SIGNING_PUBLIC_KEY:
          '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAoX9f4k2P7tQmV0v8nQ2y1hL6w3Z9R0c8a4E5d7F1G2I=\n-----END PUBLIC KEY-----',
      },
    ],
    {
      'ui.owner': 'payments-platform',
      'ui.tags': 'pci,billing,tier-1,soc2',
      'ui.shared': 'dwh',
    },
  )

  // 2. core-web
  await writeKvSecretVersions(
    'secret',
    'core-web',
    'development',
    [
      {
        PUBLIC_APP_URL: 'http://localhost:5173',
        NEXTAUTH_SECRET: 'dev_session_secret_98c31b2c',
        SENTRY_DSN: 'https://dev@o12345.ingest.sentry.io/101',
        POSTHOG_KEY: 'phc_dev_00112233',
        ENABLE_EXPERIMENTAL_GRID: 'true',
        CSP_REPORT_ONLY: 'true',
      },
    ],
    {
      'ui.owner': 'web-experience',
      'ui.tags': 'frontend,spa',
      'ui.desc': 'Customer portal & dashboard web client',
      'ui.m.PUBLIC_APP_URL': JSON.stringify({ d: 'Canonical frontend origin', v: 'url' }),
      'ui.m.ENABLE_EXPERIMENTAL_GRID': JSON.stringify({
        d: 'New virtual matrix UI flag',
        v: 'boolean',
      }),
      'ui.m.CSP_REPORT_ONLY': JSON.stringify({
        d: 'Report CSP violations without blocking',
        v: 'boolean',
      }),
    },
  )

  await writeKvSecretVersions(
    'secret',
    'core-web',
    'staging',
    [
      {
        PUBLIC_APP_URL: 'https://app.staging.company.dev',
        NEXTAUTH_SECRET: 'stg_session_secret_44fa91d0',
        SENTRY_DSN: 'https://stg@o12345.ingest.sentry.io/102',
        POSTHOG_KEY: 'phc_stg_44556677',
        ENABLE_EXPERIMENTAL_GRID: 'true',
        CSP_REPORT_ONLY: 'true',
      },
    ],
    { 'ui.owner': 'web-experience', 'ui.tags': 'frontend,spa' },
  )

  await writeKvSecretVersions(
    'secret',
    'core-web',
    'production',
    [
      {
        PUBLIC_APP_URL: 'https://app.company.com',
        NEXTAUTH_SECRET: 'prod_session_secret_77e12d9c_rotate_q1',
        SENTRY_DSN: 'https://prod@o12345.ingest.sentry.io/103',
        POSTHOG_KEY: 'phc_prod_88990011',
        ENABLE_EXPERIMENTAL_GRID: 'false',
        CSP_REPORT_ONLY: 'false',
      },
    ],
    { 'ui.owner': 'web-experience', 'ui.tags': 'frontend,spa,prod' },
  )

  // 3. auth-service
  await writeKvSecretVersions(
    'secret',
    'auth-service',
    'development',
    [
      {
        OIDC_ISSUER_URL: 'https://accounts.google.com',
        OIDC_CLIENT_ID: 'bao-dev-client-01',
        OIDC_CLIENT_SECRET: 'oidc_sec_dev_009911',
        JWT_SIGNING_ALG: 'EdDSA',
        SESSION_TTL_SECONDS: '28800',
        ALLOW_PASSWORD_FALLBACK: 'true',
      },
    ],
    {
      'ui.owner': 'identity-team',
      'ui.tags': 'oidc,iam,critical',
      'ui.desc': 'SSO, token broker & RBAC directory service',
      'ui.m.OIDC_ISSUER_URL': JSON.stringify({ d: 'Upstream IdP discovery URL', v: 'url' }),
      'ui.m.ALLOW_PASSWORD_FALLBACK': JSON.stringify({
        d: 'Allow local userpass login',
        v: 'boolean',
      }),
    },
  )

  await writeKvSecretVersions(
    'secret',
    'auth-service',
    'staging',
    [
      {
        OIDC_ISSUER_URL: 'https://sso.staging.company.dev/realms/eng',
        OIDC_CLIENT_ID: 'bao-stg-client-01',
        OIDC_CLIENT_SECRET: 'oidc_sec_stg_778822',
        JWT_SIGNING_ALG: 'EdDSA',
        SESSION_TTL_SECONDS: '14400',
        ALLOW_PASSWORD_FALLBACK: 'false',
      },
    ],
    { 'ui.owner': 'identity-team', 'ui.tags': 'oidc,iam,critical' },
  )

  await writeKvSecretVersions(
    'secret',
    'auth-service',
    'production',
    [
      {
        OIDC_ISSUER_URL: 'https://sso.company.com/realms/prod',
        OIDC_CLIENT_ID: 'bao-prod-client-01',
        OIDC_CLIENT_SECRET: 'oidc_sec_prod_334455_strict',
        JWT_SIGNING_ALG: 'EdDSA',
        SESSION_TTL_SECONDS: '7200',
        ALLOW_PASSWORD_FALLBACK: 'false',
      },
    ],
    { 'ui.owner': 'identity-team', 'ui.tags': 'oidc,iam,critical,soc2' },
  )

  // 4. data-pipeline (with extra qa env to prove arbitrary env column support!)
  await writeKvSecretVersions(
    'secret',
    'data-pipeline',
    'development',
    [
      {
        KAFKA_BROKERS: 'localhost:9092',
        SNOWFLAKE_ACCOUNT: 'xy12345.us-east-1',
        SNOWFLAKE_PRIVATE_KEY: 'pk_dev_mock_key',
        CLICKHOUSE_URL: 'http://localhost:8123',
        BATCH_SIZE: '500',
        DRY_RUN: 'true',
      },
    ],
    {
      'ui.owner': 'data-eng',
      'ui.tags': 'etl,kafka,warehouse',
      'ui.desc': 'Streaming CDC & analytics ingestion workers',
      'ui.m.DRY_RUN': JSON.stringify({ d: 'Skip warehouse commits', v: 'boolean' }),
      'ui.m.CLICKHOUSE_URL': JSON.stringify({ d: 'ClickHouse HTTP endpoint', v: 'url' }),
    },
  )

  await writeKvSecretVersions(
    'secret',
    'data-pipeline',
    'staging',
    [
      {
        KAFKA_BROKERS: 'kafka-1.stg.internal:9093,kafka-2.stg.internal:9093',
        SNOWFLAKE_ACCOUNT: 'xy12345.us-east-1',
        SNOWFLAKE_PRIVATE_KEY: 'pk_stg_rotated_01',
        CLICKHOUSE_URL: 'https://ch.stg.internal:8443',
        BATCH_SIZE: '2500',
        DRY_RUN: 'false',
      },
    ],
    { 'ui.owner': 'data-eng', 'ui.tags': 'etl,kafka,warehouse' },
  )

  await writeKvSecretVersions(
    'secret',
    'data-pipeline',
    'production',
    [
      {
        KAFKA_BROKERS:
          'kafka-1.prod.internal:9093,kafka-2.prod.internal:9093,kafka-3.prod.internal:9093',
        SNOWFLAKE_ACCOUNT: 'prod9988.us-east-1',
        SNOWFLAKE_PRIVATE_KEY: 'pk_prod_hsm_backed_09',
        CLICKHOUSE_URL: 'https://ch.prod.internal:8443',
        BATCH_SIZE: '5000',
        DRY_RUN: 'false',
      },
    ],
    { 'ui.owner': 'data-eng', 'ui.tags': 'etl,kafka,warehouse', 'ui.shared': 'dwh' },
  )

  // 5. Shared multi-env bundle: shared/dwh (consumed by payments-api & data-pipeline)
  await writeKvSecretVersions(
    'secret',
    'shared/dwh',
    'development',
    [
      {
        DWH_HOST: 'dwh-dev.internal.local',
        DWH_PORT: '5432',
        DWH_DATABASE: 'analytics_dev',
        DWH_USER: 'dwh_dev_reader',
        DWH_PASSWORD: 'dwh_dev_password_local_01',
        DWH_SSL_MODE: 'disable',
      },
    ],
    {
      'ui.owner': 'data-eng',
      'ui.desc': 'Shared data warehouse credentials inherited across services',
      'ui.tags': 'shared,dwh,warehouse',
      'ui.m.DWH_HOST': JSON.stringify({ d: 'Primary warehouse hostname', t: ['dwh'] }),
      'ui.m.DWH_PASSWORD': JSON.stringify({ d: 'Rotated quarterly by data-eng', t: ['dwh'] }),
    },
  )

  await writeKvSecretVersions(
    'secret',
    'shared/dwh',
    'staging',
    [
      {
        DWH_HOST: 'dwh-stg.internal.local',
        DWH_PORT: '5432',
        DWH_DATABASE: 'analytics_stg',
        DWH_USER: 'dwh_stg_svc',
        DWH_PASSWORD: 'dwh_stg_92f8a1c3d4e5f6a7b8c9',
        DWH_SSL_MODE: 'require',
      },
    ],
    { 'ui.owner': 'data-eng', 'ui.tags': 'shared,dwh' },
  )

  await writeKvSecretVersions(
    'secret',
    'shared/dwh',
    'production',
    [
      {
        DWH_HOST: 'dwh-prod.internal.local',
        DWH_PORT: '5432',
        DWH_DATABASE: 'analytics_prod',
        DWH_USER: 'dwh_prod_svc',
        DWH_PASSWORD: 'dwh_prod_71c9e4b2a8f603d5e9a1',
        DWH_SSL_MODE: 'verify-full',
      },
    ],
    { 'ui.owner': 'data-eng', 'ui.tags': 'shared,dwh,tier-1' },
  )

  // Also seed a non-app nested folder so the generic KV Browser shows rich hierarchy
  await writeKvSecretVersions(
    'secret',
    'shared/infra',
    'dns-cloudflare',
    [
      {
        CLOUDFLARE_API_TOKEN: 'cf_tok_shared_infra_9911',
        CLOUDFLARE_ZONE_ID: 'z9081726354',
      },
    ],
    { 'ui.owner': 'sre', 'ui.tags': 'shared,dns' },
  )
}

async function seedTransit(): Promise<void> {
  console.log('→ Configuring Transit engine transit/...')
  await ensureMount('transit', 'transit')

  const keys: Array<{ name: string; type: string }> = [
    { name: 'app-pii', type: 'aes256-gcm96' },
    { name: 'jwt-signing', type: 'ed25519' },
    { name: 'webhook-hmac', type: 'aes256-gcm96' },
  ]

  for (const key of keys) {
    const existing = await baoFetch(`transit/keys/${key.name}`, { okStatuses: [200, 404] })
    if (existing.status === 404) {
      await baoFetch(`transit/keys/${key.name}`, {
        method: 'POST',
        body: { type: key.type },
      })
    }
  }
}

async function seedPki(): Promise<void> {
  console.log('→ Configuring PKI engine pki/...')
  await ensureMount('pki', 'pki')
  await baoFetch('sys/mounts/pki/tune', {
    method: 'POST',
    body: { max_lease_ttl: '87600h' },
  })

  const caCheck = await baoFetch('pki/cert/ca', { okStatuses: [200, 400, 404] })
  if (caCheck.status !== 200 || !caCheck.data) {
    await baoFetch('pki/root/generate/internal', {
      method: 'POST',
      body: {
        common_name: 'OpenBao Internal Root CA',
        issuer_name: 'lockplate-root',
        ttl: '87600h',
      },
    })
  }

  await baoFetch('pki/config/urls', {
    method: 'POST',
    body: {
      issuing_certificates: `${BAO_ADDR}/v1/pki/ca`,
      crl_distribution_points: `${BAO_ADDR}/v1/pki/crl`,
    },
  })

  await baoFetch('pki/roles/internal-services', {
    method: 'POST',
    body: {
      allowed_domains: ['internal.local', 'svc.cluster.local'],
      allow_subdomains: true,
      max_ttl: '720h',
      ttl: '168h',
    },
  })

  await baoFetch('pki/roles/edge-tls', {
    method: 'POST',
    body: {
      allowed_domains: ['company.dev', 'company.com'],
      allow_subdomains: true,
      max_ttl: '168h',
      ttl: '72h',
    },
  })

  const certList = await baoFetch<{ data?: { keys?: string[] } }>('pki/certs?list=true', {
    okStatuses: [200, 404],
  })
  if ((certList.data.data?.keys?.length ?? 0) < 2) {
    await baoFetch('pki/issue/internal-services', {
      method: 'POST',
      body: { common_name: 'payments.internal.local', ttl: '168h' },
    })
    await baoFetch('pki/issue/edge-tls', {
      method: 'POST',
      body: { common_name: 'api.company.dev', ttl: '72h' },
    })
  }
}

async function seedDatabase(): Promise<void> {
  console.log('→ Configuring Database engine database/ with PostgreSQL...')
  await ensureMount('database', 'database')

  let lastError: unknown = null
  for (let attempt = 1; attempt <= 10; attempt++) {
    try {
      await baoFetch('database/config/app-postgres', {
        method: 'POST',
        body: {
          plugin_name: 'postgresql-database-plugin',
          allowed_roles: ['app-readonly', 'app-readwrite'],
          connection_url:
            'postgresql://{{username}}:{{password}}@postgres:5432/appdb?sslmode=disable',
          username: 'bao_admin',
          password: 'bao_admin_pass',
        },
      })
      lastError = null
      break
    } catch (err) {
      lastError = err
      await Bun.sleep(1000)
    }
  }
  if (lastError) {
    throw lastError
  }

  await baoFetch('database/roles/app-readonly', {
    method: 'POST',
    body: {
      db_name: 'app-postgres',
      creation_statements: [
        `CREATE ROLE "{{name}}" WITH LOGIN PASSWORD '{{password}}' VALID UNTIL '{{expiration}}';`,
        `GRANT SELECT ON ALL TABLES IN SCHEMA public TO "{{name}}";`,
      ],
      default_ttl: '1h',
      max_ttl: '24h',
    },
  })

  await baoFetch('database/roles/app-readwrite', {
    method: 'POST',
    body: {
      db_name: 'app-postgres',
      creation_statements: [
        `CREATE ROLE "{{name}}" WITH LOGIN PASSWORD '{{password}}' VALID UNTIL '{{expiration}}';`,
        `GRANT ALL PRIVILEGES ON SCHEMA public TO "{{name}}";`,
      ],
      default_ttl: '30m',
      max_ttl: '12h',
    },
  })
}

async function seedPoliciesAndAuth(): Promise<{ developerToken: string }> {
  console.log('→ Configuring ACL policies and OIDC auth mount...')

  try {
    await ensureAuthMethod('oidc', 'oidc', 'Company OIDC SSO (ready for IdP configuration)')
  } catch (err) {
    console.warn('  Note: auth/oidc/ skipped:', err instanceof Error ? err.message : String(err))
  }

  try {
    await ensureAuthMethod('userpass', 'userpass', 'Username & password authentication')
    await baoFetch('auth/userpass/users/admin', {
      method: 'POST',
      body: {
        password: 'openbao-admin',
        token_policies: ['platform-admin'],
      },
    })
    await baoFetch('auth/userpass/users/engineer', {
      method: 'POST',
      body: {
        password: 'openbao-dev',
        token_policies: ['developer-standard'],
      },
    })
  } catch (err) {
    console.warn(
      '  Note: auth/userpass/ skipped:',
      err instanceof Error ? err.message : String(err),
    )
  }

  const policies: Record<string, string> = {
    'platform-admin': `
# Full platform administrator access
path "secret/*" {
  capabilities = ["create", "read", "update", "patch", "delete", "list"]
}
path "transit/*" {
  capabilities = ["create", "read", "update", "delete", "list"]
}
path "pki/*" {
  capabilities = ["create", "read", "update", "delete", "list"]
}
path "database/*" {
  capabilities = ["create", "read", "update", "delete", "list"]
}
path "sys/policies/acl/*" {
  capabilities = ["create", "read", "update", "delete", "list"]
}
`,
    'developer-standard': `
# Full write access to dev and staging; read-only on production
path "secret/metadata" {
  capabilities = ["list"]
}
path "secret/metadata/*" {
  capabilities = ["list", "read"]
}
path "secret/data/+/development" {
  capabilities = ["create", "read", "update", "patch", "delete"]
}
path "secret/metadata/+/development" {
  capabilities = ["create", "read", "update", "delete", "list"]
}
path "secret/data/+/staging" {
  capabilities = ["create", "read", "update", "patch", "delete"]
}
path "secret/metadata/+/staging" {
  capabilities = ["create", "read", "update", "delete", "list"]
}
path "secret/data/+/production" {
  capabilities = ["read"]
}
path "secret/metadata/shared/*" {
  capabilities = ["list", "read"]
}
path "secret/data/shared/+/development" {
  capabilities = ["read"]
}
path "secret/data/shared/+/staging" {
  capabilities = ["read"]
}
path "secret/data/shared/+/production" {
  capabilities = ["read"]
}
path "transit/encrypt/app-pii" {
  capabilities = ["update"]
}
path "transit/keys" {
  capabilities = ["list"]
}
path "transit/keys/*" {
  capabilities = ["read"]
}
path "database/roles" {
  capabilities = ["list"]
}
path "database/creds/app-readonly" {
  capabilities = ["read"]
}
path "pki/roles" {
  capabilities = ["list"]
}
path "pki/issue/internal-services" {
  capabilities = ["create", "update"]
}
`,
    'payments-maintainer': `
# Payments team scoped access
path "secret/metadata/payments-api/*" {
  capabilities = ["create", "read", "update", "delete", "list"]
}
path "secret/data/payments-api/*" {
  capabilities = ["create", "read", "update", "patch", "delete"]
}
path "transit/encrypt/app-pii" {
  capabilities = ["update"]
}
path "transit/decrypt/app-pii" {
  capabilities = ["update"]
}
`,
    'security-readonly': `
# Read-only security audit access across metadata and policies
path "secret/metadata/*" {
  capabilities = ["read", "list"]
}
path "pki/certs" {
  capabilities = ["list"]
}
path "pki/cert/*" {
  capabilities = ["read"]
}
path "sys/policies/acl" {
  capabilities = ["list"]
}
path "sys/policies/acl/*" {
  capabilities = ["read"]
}
`,
  }

  for (const [name, policy] of Object.entries(policies)) {
    await baoFetch(`sys/policies/acl/${name}`, {
      method: 'PUT',
      body: { policy: policy.trim() },
    })
  }

  const tokenRes = await baoFetch<{ auth?: { client_token?: string } }>('auth/token/create', {
    method: 'POST',
    body: {
      display_name: 'developer-engineer',
      policies: ['developer-standard'],
      ttl: '720h',
      renewable: true,
      meta: {
        role: 'developer',
        team: 'platform',
      },
    },
  })

  const developerToken = tokenRes.data.auth?.client_token ?? ''
  return { developerToken }
}

async function main(): Promise<void> {
  console.log(`Seeding OpenBao at ${BAO_ADDR}...`)
  await waitForHealth()
  await seedKvApps()
  await seedTransit()
  await seedPki()
  await seedDatabase()
  const { developerToken } = await seedPoliciesAndAuth()

  console.log('\n✅ Lockplate seed complete!\n')
  console.log(`  URL:                 http://localhost:5173`)
  console.log(`  OpenBao API:         ${BAO_ADDR}`)
  console.log(`  Admin Root Token:    ${BAO_TOKEN}`)
  console.log(`  Developer Token:     ${developerToken}`)
  console.log(`  Userpass Admin:      admin / openbao-admin`)
  console.log(`  Userpass Engineer:   engineer / openbao-dev`)
  console.log('')
}

await main()
