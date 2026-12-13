/**
 * The demo seed writes well-known credentials (`dev-root-token`, userpass
 * `admin` / `openbao-admin`, a shared Postgres password). It must never run
 * against anything but a throwaway local OpenBao, so refuse anything else
 * unless the operator opts in loudly.
 */

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

export const ALLOW_REMOTE_SEED_ENV = 'LOCKPLATE_ALLOW_REMOTE_SEED'

export function isLoopbackAddress(addr: string): boolean {
  try {
    const { hostname } = new URL(addr)
    return LOOPBACK_HOSTS.has(hostname.toLowerCase()) || /^127(\.\d{1,3}){3}$/.test(hostname)
  } catch {
    return false
  }
}

/** Returns an error message when seeding `addr` is not allowed, otherwise `null`. */
export function seedTargetProblem(
  addr: string,
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (isLoopbackAddress(addr) || env[ALLOW_REMOTE_SEED_ENV] === '1') return null
  return [
    `Refusing to seed ${addr}: it is not a loopback address.`,
    'The demo seed creates well-known credentials (dev-root-token, admin/openbao-admin,',
    'engineer/openbao-dev) and must only run against a disposable local OpenBao.',
    `If this really is a throwaway instance, re-run with ${ALLOW_REMOTE_SEED_ENV}=1.`,
  ].join('\n')
}
