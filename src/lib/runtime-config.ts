import { useQuery } from '@tanstack/react-query'

/**
 * Deployment-level switches served by the proxy at `/runtime-config.json`
 * (rendered from environment variables, so the SPA stays stateless and the
 * image needs no rebuild). Every field defaults to the safest value, so a
 * missing, malformed, or unreachable file never turns a feature on.
 */
export interface RuntimeConfig {
  /** Whether the same-origin OpenBao legacy UI (`/legacy-ui/`) is enabled. */
  legacyUi: boolean
}

export const DEFAULT_RUNTIME_CONFIG: RuntimeConfig = { legacyUi: false }

export function parseRuntimeConfig(raw: unknown): RuntimeConfig {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_RUNTIME_CONFIG
  const record = raw as Record<string, unknown>
  return { legacyUi: record.legacyUi === true }
}

async function fetchRuntimeConfig(): Promise<RuntimeConfig> {
  try {
    const res = await fetch('/runtime-config.json', { cache: 'no-store' })
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) {
      return DEFAULT_RUNTIME_CONFIG
    }
    return parseRuntimeConfig(await res.json())
  } catch {
    return DEFAULT_RUNTIME_CONFIG
  }
}

export function useRuntimeConfig(): RuntimeConfig {
  const { data } = useQuery({
    queryKey: ['runtime-config'],
    queryFn: fetchRuntimeConfig,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  })
  // `vite dev` proxies /legacy-ui straight to OpenBao, so keep the link visible there.
  if (import.meta.env.DEV) return { ...DEFAULT_RUNTIME_CONFIG, ...data, legacyUi: true }
  return data ?? DEFAULT_RUNTIME_CONFIG
}
