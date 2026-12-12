import type {
  AclPolicy,
  BaoAuth,
  DbRole,
  KvMetadata,
  KvReadSecret,
  KvSecretVersionInfo,
  PkiCertRecord,
  PkiIssuedCert,
  PkiRole,
  SysHealth,
  TokenSelf,
  TransitKeyInfo,
  UiMountsData,
} from './schemas'
import {
  capabilitiesSelf,
  createIdentityGroup,
  deletePolicy,
  exchangeOidcCallback,
  getOidcAuthUrl,
  health,
  listAuthMethods,
  listIdentityEntities,
  listIdentityGroups,
  listPolicies,
  listSysMounts,
  loginAppRole,
  loginLdap,
  loginUserpass,
  lookupSelf,
  readIdentityEntity,
  readIdentityGroup,
  readPolicy,
  renewLease,
  renewSelf,
  revokeLease,
  revokeSelf,
  uiMounts,
  writePolicy,
} from './endpoints/auth'
import {
  deleteKvMetadata,
  deleteKvVersions,
  destroyKvVersions,
  listKvKeys,
  lookupWrappedToken,
  patchKvSecret,
  readKvMetadata,
  readKvSecret,
  undeleteKvVersions,
  unwrapSecret,
  updateKvMetadata,
  wrapSecret,
  writeKvSecret,
} from './endpoints/kv'
import {
  createTransitKey,
  generateDbCreds,
  issuePkiCert,
  listDbRoles,
  listPkiCerts,
  listPkiRoles,
  listTransitKeys,
  readDbRole,
  readPkiCert,
  readPkiCrlPem,
  readPkiIssuer,
  readPkiRole,
  readTransitKey,
  revokePkiCert,
  rotateTransitKey,
  transitDecrypt,
  transitEncrypt,
  transitHmac,
  transitRewrap,
  transitSign,
  transitVerify,
  type DynamicDbCredentials,
} from './endpoints/engines'
import type {
  AuthMethodEntry,
  IdentityEntityDetail,
  IdentityEntitySummary,
  IdentityGroupDetail,
  IdentityGroupSummary,
  SysMountEntry,
} from './endpoints/identity'
import { OpenBaoTransport, type OpenBaoClientConfig } from './transport'

export { OpenBaoError, decodeUtf8Base64, encodeUtf8Base64 } from './transport'
export type { OpenBaoClientConfig } from './transport'
export type { DynamicDbCredentials } from './endpoints/engines'
export type {
  AuthMethodEntry,
  IdentityAlias,
  IdentityEntityDetail,
  IdentityEntitySummary,
  IdentityGroupDetail,
  IdentityGroupSummary,
  SysMountEntry,
} from './endpoints/identity'

/**
 * High-level OpenBao API client.
 *
 * Each method delegates to a focused domain endpoint module while sharing a
 * single {@link OpenBaoTransport} instance for authentication, encoding and
 * error handling.
 */
export class OpenBaoClient {
  private readonly transport: OpenBaoTransport

  constructor(config: OpenBaoClientConfig = {}) {
    this.transport = new OpenBaoTransport(config)
  }

  // -------------------------------------------------------------------------
  // System & Auth
  // -------------------------------------------------------------------------

  async health(): Promise<SysHealth> {
    return health(this.transport)
  }

  async lookupSelf(): Promise<TokenSelf> {
    return lookupSelf(this.transport)
  }

  async renewSelf(increment?: string): Promise<BaoAuth> {
    return renewSelf(this.transport, increment)
  }

  async revokeSelf(): Promise<void> {
    return revokeSelf(this.transport)
  }

  async getOidcAuthUrl(params: {
    mount: string
    role?: string
    redirectUri: string
    clientNonce: string
  }): Promise<string> {
    return getOidcAuthUrl(this.transport, params)
  }

  async exchangeOidcCallback(params: {
    mount: string
    code: string
    state: string
    clientNonce: string
  }): Promise<BaoAuth> {
    return exchangeOidcCallback(this.transport, params)
  }

  async loginUserpass(params: {
    mount?: string
    username: string
    password: string
  }): Promise<BaoAuth> {
    return loginUserpass(this.transport, params)
  }

  async loginLdap(params: {
    mount?: string
    username: string
    password: string
  }): Promise<BaoAuth> {
    return loginLdap(this.transport, params)
  }

  async loginAppRole(params: {
    mount?: string
    roleId: string
    secretId?: string
  }): Promise<BaoAuth> {
    return loginAppRole(this.transport, params)
  }

  async uiMounts(): Promise<UiMountsData> {
    return uiMounts(this.transport)
  }

  async capabilitiesSelf(paths: string[]): Promise<Record<string, string[]>> {
    return capabilitiesSelf(this.transport, paths)
  }

  async listPolicies(): Promise<string[]> {
    return listPolicies(this.transport)
  }

  async readPolicy(name: string): Promise<AclPolicy> {
    return readPolicy(this.transport, name)
  }

  async writePolicy(name: string, policy: string): Promise<void> {
    return writePolicy(this.transport, name, policy)
  }

  async deletePolicy(name: string): Promise<void> {
    return deletePolicy(this.transport, name)
  }

  async renewLease(
    leaseId: string,
    increment?: number,
  ): Promise<{
    leaseId: string
    leaseDuration: number
    renewable: boolean
  }> {
    return renewLease(this.transport, leaseId, increment)
  }

  async revokeLease(leaseId: string): Promise<void> {
    return revokeLease(this.transport, leaseId)
  }

  // -------------------------------------------------------------------------
  // KV v2 Engine
  // -------------------------------------------------------------------------

  async listKvKeys(mount: string, subPath = ''): Promise<string[]> {
    return listKvKeys(this.transport, mount, subPath)
  }

  async readKvSecret(mount: string, subPath: string, version?: number): Promise<KvReadSecret> {
    return readKvSecret(this.transport, mount, subPath, version)
  }

  async readKvMetadata(mount: string, subPath: string): Promise<KvMetadata | null> {
    return readKvMetadata(this.transport, mount, subPath)
  }

  async writeKvSecret(params: {
    mount: string
    path: string
    data: Record<string, string>
    cas?: number
  }): Promise<KvSecretVersionInfo> {
    return writeKvSecret(this.transport, params)
  }

  async patchKvSecret(params: {
    mount: string
    path: string
    data: Record<string, string | null>
    cas?: number
  }): Promise<KvSecretVersionInfo> {
    return patchKvSecret(this.transport, params)
  }

  async updateKvMetadata(params: {
    mount: string
    path: string
    customMetadata?: Record<string, string | null>
    maxVersions?: number
    casRequired?: boolean
  }): Promise<void> {
    return updateKvMetadata(this.transport, params)
  }

  async deleteKvVersions(mount: string, path: string, versions: number[]): Promise<void> {
    return deleteKvVersions(this.transport, mount, path, versions)
  }

  async undeleteKvVersions(mount: string, path: string, versions: number[]): Promise<void> {
    return undeleteKvVersions(this.transport, mount, path, versions)
  }

  async destroyKvVersions(mount: string, path: string, versions: number[]): Promise<void> {
    return destroyKvVersions(this.transport, mount, path, versions)
  }

  async deleteKvMetadata(mount: string, path: string): Promise<void> {
    return deleteKvMetadata(this.transport, mount, path)
  }

  // -------------------------------------------------------------------------
  // Response Wrapping (sys/wrapping)
  // -------------------------------------------------------------------------

  async wrapSecret(params: {
    data: Record<string, string>
    ttl: string
  }): Promise<{ token: string; ttl: number; creationTime: string }> {
    return wrapSecret(this.transport, params)
  }

  async lookupWrappedToken(wrappingToken: string): Promise<{
    creationTime: string
    creationTtl: number
    creationPath: string
  }> {
    return lookupWrappedToken(this.transport, wrappingToken)
  }

  async unwrapSecret(wrappingToken: string): Promise<Record<string, string>> {
    return unwrapSecret(this.transport, wrappingToken)
  }

  // -------------------------------------------------------------------------
  // Transit Engine
  // -------------------------------------------------------------------------

  async listTransitKeys(mount: string): Promise<string[]> {
    return listTransitKeys(this.transport, mount)
  }

  async readTransitKey(mount: string, name: string): Promise<TransitKeyInfo> {
    return readTransitKey(this.transport, mount, name)
  }

  async createTransitKey(mount: string, name: string, type: string): Promise<void> {
    return createTransitKey(this.transport, mount, name, type)
  }

  async rotateTransitKey(mount: string, name: string): Promise<void> {
    return rotateTransitKey(this.transport, mount, name)
  }

  async transitEncrypt(mount: string, key: string, plaintextB64: string, contextB64?: string) {
    return transitEncrypt(this.transport, mount, key, plaintextB64, contextB64)
  }

  async transitDecrypt(mount: string, key: string, ciphertext: string, contextB64?: string) {
    return transitDecrypt(this.transport, mount, key, ciphertext, contextB64)
  }

  async transitSign(mount: string, key: string, inputB64: string, hashAlgorithm?: string) {
    return transitSign(this.transport, mount, key, inputB64, hashAlgorithm)
  }

  async transitVerify(
    mount: string,
    key: string,
    inputB64: string,
    signature: string,
    hashAlgorithm?: string,
  ): Promise<boolean> {
    return transitVerify(this.transport, mount, key, inputB64, signature, hashAlgorithm)
  }

  async transitHmac(mount: string, key: string, inputB64: string, algorithm = 'sha2-256') {
    return transitHmac(this.transport, mount, key, inputB64, algorithm)
  }

  async transitRewrap(mount: string, key: string, ciphertext: string, contextB64?: string) {
    return transitRewrap(this.transport, mount, key, ciphertext, contextB64)
  }

  // -------------------------------------------------------------------------
  // PKI Engine
  // -------------------------------------------------------------------------

  async listPkiRoles(mount: string): Promise<string[]> {
    return listPkiRoles(this.transport, mount)
  }

  async readPkiRole(mount: string, role: string): Promise<PkiRole> {
    return readPkiRole(this.transport, mount, role)
  }

  async issuePkiCert(params: {
    mount: string
    role: string
    commonName: string
    altNames?: string
    ipSans?: string
    ttl?: string
  }): Promise<PkiIssuedCert> {
    return issuePkiCert(this.transport, params)
  }

  async listPkiCerts(mount: string): Promise<string[]> {
    return listPkiCerts(this.transport, mount)
  }

  async readPkiCert(mount: string, serial: string): Promise<PkiCertRecord> {
    return readPkiCert(this.transport, mount, serial)
  }

  async revokePkiCert(mount: string, serialNumber: string) {
    return revokePkiCert(this.transport, mount, serialNumber)
  }

  async readPkiIssuer(mount: string, issuer = 'default') {
    return readPkiIssuer(this.transport, mount, issuer)
  }

  async readPkiCrlPem(mount: string): Promise<string> {
    return readPkiCrlPem(this.transport, mount)
  }

  // -------------------------------------------------------------------------
  // Database Engine
  // -------------------------------------------------------------------------

  async listDbRoles(mount: string): Promise<string[]> {
    return listDbRoles(this.transport, mount)
  }

  async readDbRole(mount: string, role: string): Promise<DbRole> {
    return readDbRole(this.transport, mount, role)
  }

  async generateDbCreds(mount: string, role: string): Promise<DynamicDbCredentials> {
    return generateDbCreds(this.transport, mount, role)
  }

  // -------------------------------------------------------------------------
  // Identity, Auth Methods & System Mounts
  // -------------------------------------------------------------------------

  async listIdentityEntities(): Promise<IdentityEntitySummary[]> {
    return listIdentityEntities(this.transport)
  }

  async readIdentityEntity(id: string): Promise<IdentityEntityDetail> {
    return readIdentityEntity(this.transport, id)
  }

  async listIdentityGroups(): Promise<IdentityGroupSummary[]> {
    return listIdentityGroups(this.transport)
  }

  async readIdentityGroup(id: string): Promise<IdentityGroupDetail> {
    return readIdentityGroup(this.transport, id)
  }

  async listAuthMethods(): Promise<AuthMethodEntry[]> {
    return listAuthMethods(this.transport)
  }

  async listSysMounts(): Promise<SysMountEntry[]> {
    return listSysMounts(this.transport)
  }

  async createIdentityGroup(name: string): Promise<void> {
    return createIdentityGroup(this.transport, name)
  }
}

/** Shared default client instance for callers that configure it later. */
export const openBaoClient = new OpenBaoClient()
