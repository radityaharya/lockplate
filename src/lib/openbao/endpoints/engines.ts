import { z } from 'zod'
import {
  baoErrorPayloadSchema,
  dbCredsDataSchema,
  dbListRolesDataSchema,
  dbRoleDataSchema,
  pkiCertReadDataSchema,
  pkiIssueDataSchema,
  pkiListDataSchema,
  pkiRevokeDataSchema,
  pkiRoleDataSchema,
  transitDecryptDataSchema,
  transitEncryptDataSchema,
  transitHmacDataSchema,
  transitKeyListDataSchema,
  transitKeyReadDataSchema,
  transitSignDataSchema,
  transitVerifyDataSchema,
  type DbRole,
  type PkiCertRecord,
  type PkiIssuedCert,
  type PkiRole,
  type TransitKeyInfo,
} from '../schemas'
import { OpenBaoError, normalizeMountPath, type OpenBaoTransport } from '../transport'

export interface DynamicDbCredentials {
  leaseId: string
  leaseDuration: number
  renewable: boolean
  username: string
  password: string
}

// ---------------------------------------------------------------------------
// Transit
// ---------------------------------------------------------------------------

export async function listTransitKeys(
  transport: OpenBaoTransport,
  mount: string,
): Promise<string[]> {
  const cleanMount = normalizeMountPath(mount)
  try {
    const res = await transport.requestEnvelope(
      `${cleanMount}/keys?list=true`,
      transitKeyListDataSchema,
    )
    return res.data?.keys ?? []
  } catch (err) {
    if (err instanceof OpenBaoError && err.isNotFound) return []
    throw err
  }
}

export async function readTransitKey(
  transport: OpenBaoTransport,
  mount: string,
  name: string,
): Promise<TransitKeyInfo> {
  const cleanMount = normalizeMountPath(mount)
  const res = await transport.requestEnvelope(
    `${cleanMount}/keys/${encodeURIComponent(name)}`,
    transitKeyReadDataSchema,
  )
  if (!res.data) {
    throw new OpenBaoError(404, ['Transit key not found'], `${cleanMount}/keys/${name}`)
  }
  return res.data
}

export async function createTransitKey(
  transport: OpenBaoTransport,
  mount: string,
  name: string,
  type: string,
): Promise<void> {
  const cleanMount = normalizeMountPath(mount)
  await transport.requestVoid(`${cleanMount}/keys/${encodeURIComponent(name)}`, {
    method: 'POST',
    body: { type },
  })
}

export async function rotateTransitKey(
  transport: OpenBaoTransport,
  mount: string,
  name: string,
): Promise<void> {
  const cleanMount = normalizeMountPath(mount)
  await transport.requestVoid(`${cleanMount}/keys/${encodeURIComponent(name)}/rotate`, {
    method: 'POST',
    body: {},
  })
}

export async function transitEncrypt(
  transport: OpenBaoTransport,
  mount: string,
  key: string,
  plaintextB64: string,
  contextB64?: string,
) {
  const cleanMount = normalizeMountPath(mount)
  const res = await transport.requestEnvelope(
    `${cleanMount}/encrypt/${encodeURIComponent(key)}`,
    transitEncryptDataSchema,
    {
      method: 'POST',
      body: {
        plaintext: plaintextB64,
        ...(contextB64 ? { context: contextB64 } : {}),
      },
    },
  )
  if (!res.data) {
    throw new OpenBaoError(500, ['Empty transit encrypt response'], `${cleanMount}/encrypt/${key}`)
  }
  return res.data
}

export async function transitDecrypt(
  transport: OpenBaoTransport,
  mount: string,
  key: string,
  ciphertext: string,
  contextB64?: string,
) {
  const cleanMount = normalizeMountPath(mount)
  const res = await transport.requestEnvelope(
    `${cleanMount}/decrypt/${encodeURIComponent(key)}`,
    transitDecryptDataSchema,
    {
      method: 'POST',
      body: {
        ciphertext,
        ...(contextB64 ? { context: contextB64 } : {}),
      },
    },
  )
  if (!res.data) {
    throw new OpenBaoError(500, ['Empty transit decrypt response'], `${cleanMount}/decrypt/${key}`)
  }
  return res.data
}

export async function transitSign(
  transport: OpenBaoTransport,
  mount: string,
  key: string,
  inputB64: string,
  hashAlgorithm?: string,
) {
  const cleanMount = normalizeMountPath(mount)
  const res = await transport.requestEnvelope(
    `${cleanMount}/sign/${encodeURIComponent(key)}`,
    transitSignDataSchema,
    {
      method: 'POST',
      body: {
        input: inputB64,
        ...(hashAlgorithm ? { hash_algorithm: hashAlgorithm } : {}),
      },
    },
  )
  if (!res.data) {
    throw new OpenBaoError(500, ['Empty transit sign response'], `${cleanMount}/sign/${key}`)
  }
  return res.data
}

export async function transitVerify(
  transport: OpenBaoTransport,
  mount: string,
  key: string,
  inputB64: string,
  signature: string,
  hashAlgorithm?: string,
): Promise<boolean> {
  const cleanMount = normalizeMountPath(mount)
  const res = await transport.requestEnvelope(
    `${cleanMount}/verify/${encodeURIComponent(key)}`,
    transitVerifyDataSchema,
    {
      method: 'POST',
      body: {
        input: inputB64,
        signature,
        ...(hashAlgorithm ? { hash_algorithm: hashAlgorithm } : {}),
      },
    },
  )
  return res.data?.valid ?? false
}

export async function transitHmac(
  transport: OpenBaoTransport,
  mount: string,
  key: string,
  inputB64: string,
  algorithm = 'sha2-256',
) {
  const cleanMount = normalizeMountPath(mount)
  const res = await transport.requestEnvelope(
    `${cleanMount}/hmac/${encodeURIComponent(key)}/${algorithm}`,
    transitHmacDataSchema,
    {
      method: 'POST',
      body: { input: inputB64 },
    },
  )
  if (!res.data) {
    throw new OpenBaoError(500, ['Empty transit hmac response'], `${cleanMount}/hmac/${key}`)
  }
  return res.data
}

export async function transitRewrap(
  transport: OpenBaoTransport,
  mount: string,
  key: string,
  ciphertext: string,
  contextB64?: string,
) {
  const cleanMount = normalizeMountPath(mount)
  const res = await transport.requestEnvelope(
    `${cleanMount}/rewrap/${encodeURIComponent(key)}`,
    z.object({
      ciphertext: z.string(),
      key_version: z.number().optional(),
    }),
    {
      method: 'POST',
      body: {
        ciphertext,
        ...(contextB64 ? { context: contextB64 } : {}),
      },
    },
  )
  if (!res.data) {
    throw new OpenBaoError(500, ['Empty transit rewrap response'], `${cleanMount}/rewrap/${key}`)
  }
  return res.data
}

// ---------------------------------------------------------------------------
// PKI
// ---------------------------------------------------------------------------

export async function listPkiRoles(transport: OpenBaoTransport, mount: string): Promise<string[]> {
  const cleanMount = normalizeMountPath(mount)
  try {
    const res = await transport.requestEnvelope(`${cleanMount}/roles?list=true`, pkiListDataSchema)
    return res.data?.keys ?? []
  } catch (err) {
    if (err instanceof OpenBaoError && err.isNotFound) return []
    throw err
  }
}

export async function readPkiRole(
  transport: OpenBaoTransport,
  mount: string,
  role: string,
): Promise<PkiRole> {
  const cleanMount = normalizeMountPath(mount)
  const res = await transport.requestEnvelope(
    `${cleanMount}/roles/${encodeURIComponent(role)}`,
    pkiRoleDataSchema,
  )
  if (!res.data) {
    throw new OpenBaoError(404, ['PKI role not found'], `${cleanMount}/roles/${role}`)
  }
  return res.data
}

export async function issuePkiCert(
  transport: OpenBaoTransport,
  params: {
    mount: string
    role: string
    commonName: string
    altNames?: string
    ipSans?: string
    ttl?: string
  },
): Promise<PkiIssuedCert> {
  const cleanMount = normalizeMountPath(params.mount)
  const res = await transport.requestEnvelope(
    `${cleanMount}/issue/${encodeURIComponent(params.role)}`,
    pkiIssueDataSchema,
    {
      method: 'POST',
      body: {
        common_name: params.commonName,
        ...(params.altNames?.trim() ? { alt_names: params.altNames.trim() } : {}),
        ...(params.ipSans?.trim() ? { ip_sans: params.ipSans.trim() } : {}),
        ...(params.ttl?.trim() ? { ttl: params.ttl.trim() } : {}),
      },
    },
  )
  if (!res.data) {
    throw new OpenBaoError(500, ['Empty PKI issue response'], `${cleanMount}/issue/${params.role}`)
  }
  return res.data
}

export async function listPkiCerts(transport: OpenBaoTransport, mount: string): Promise<string[]> {
  const cleanMount = normalizeMountPath(mount)
  try {
    const res = await transport.requestEnvelope(`${cleanMount}/certs?list=true`, pkiListDataSchema)
    return res.data?.keys ?? []
  } catch (err) {
    if (err instanceof OpenBaoError && err.isNotFound) return []
    throw err
  }
}

export async function readPkiCert(
  transport: OpenBaoTransport,
  mount: string,
  serial: string,
): Promise<PkiCertRecord> {
  const cleanMount = normalizeMountPath(mount)
  const res = await transport.requestEnvelope(
    `${cleanMount}/cert/${encodeURIComponent(serial)}`,
    pkiCertReadDataSchema,
  )
  if (!res.data) {
    throw new OpenBaoError(404, ['Certificate not found'], `${cleanMount}/cert/${serial}`)
  }
  return res.data
}

export async function revokePkiCert(
  transport: OpenBaoTransport,
  mount: string,
  serialNumber: string,
) {
  const cleanMount = normalizeMountPath(mount)
  const res = await transport.requestEnvelope(`${cleanMount}/revoke`, pkiRevokeDataSchema, {
    method: 'POST',
    body: { serial_number: serialNumber },
  })
  return res.data
}

export async function readPkiIssuer(
  transport: OpenBaoTransport,
  mount: string,
  issuer = 'default',
) {
  const cleanMount = normalizeMountPath(mount)
  const res = await transport.requestEnvelope(
    `${cleanMount}/issuer/${encodeURIComponent(issuer)}`,
    z.object({
      certificate: z.string(),
      ca_chain: z.array(z.string()).optional(),
      issuer_id: z.string().optional(),
      issuer_name: z.string().optional(),
      crl_distribution_points: z.array(z.string()).optional(),
      ocsp_servers: z.array(z.string()).optional(),
      usage: z.string().optional(),
    }),
  )
  if (!res.data) {
    throw new OpenBaoError(404, ['PKI issuer not found'], `${cleanMount}/issuer/${issuer}`)
  }
  return res.data
}

export async function readPkiCrlPem(transport: OpenBaoTransport, mount: string): Promise<string> {
  const cleanMount = normalizeMountPath(mount)
  const apiPath = `${cleanMount}/crl/pem`
  const res = await transport.fetch(apiPath)
  const text = await res.text()
  if (!res.ok) {
    let errors: string[] = []
    try {
      const parsed = baoErrorPayloadSchema.safeParse(JSON.parse(text))
      if (parsed.success) errors = parsed.data.errors
    } catch {
      errors = []
    }
    throw new OpenBaoError(res.status, errors, apiPath)
  }
  return text
}

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------

export async function listDbRoles(transport: OpenBaoTransport, mount: string): Promise<string[]> {
  const cleanMount = normalizeMountPath(mount)
  try {
    const res = await transport.requestEnvelope(
      `${cleanMount}/roles?list=true`,
      dbListRolesDataSchema,
    )
    return res.data?.keys ?? []
  } catch (err) {
    if (err instanceof OpenBaoError && err.isNotFound) return []
    throw err
  }
}

export async function readDbRole(
  transport: OpenBaoTransport,
  mount: string,
  role: string,
): Promise<DbRole> {
  const cleanMount = normalizeMountPath(mount)
  const res = await transport.requestEnvelope(
    `${cleanMount}/roles/${encodeURIComponent(role)}`,
    dbRoleDataSchema,
  )
  if (!res.data) {
    throw new OpenBaoError(404, ['Database role not found'], `${cleanMount}/roles/${role}`)
  }
  return res.data
}

export async function generateDbCreds(
  transport: OpenBaoTransport,
  mount: string,
  role: string,
): Promise<DynamicDbCredentials> {
  const cleanMount = normalizeMountPath(mount)
  const res = await transport.requestEnvelope(
    `${cleanMount}/creds/${encodeURIComponent(role)}`,
    dbCredsDataSchema,
  )
  if (!res.data) {
    throw new OpenBaoError(500, ['Empty database creds response'], `${cleanMount}/creds/${role}`)
  }
  return {
    leaseId: res.leaseId,
    leaseDuration: res.leaseDuration,
    renewable: res.renewable,
    username: res.data.username,
    password: res.data.password,
  }
}
