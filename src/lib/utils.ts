import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0s'
  const s = Math.floor(seconds)
  const days = Math.floor(s / 86400)
  const hours = Math.floor((s % 86400) / 3600)
  const mins = Math.floor((s % 3600) / 60)
  const rem = s % 60

  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${mins}m`
  if (mins > 0) return `${mins}m ${rem}s`
  return `${rem}s`
}

export function formatRelativeTime(isoDate: string | null | undefined): string {
  if (!isoDate) return '—'
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return '—'
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000)
  if (diffSec < 5) return 'just now'
  if (diffSec < 60) return `${diffSec}s ago`
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHours = Math.floor(diffMin / 60)
  if (diffHours < 24) return `${diffHours}h ago`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays < 30) return `${diffDays}d ago`
  return date.toLocaleDateString()
}

export function normalizeMountPath(mount: string): string {
  return mount.replace(/^\/+|\/+$/g, '')
}

export function normalizeSubPath(path: string): string {
  return path.replace(/^\/+|\/+$/g, '')
}

export function envToneClass(env: string): {
  badge: string
  dot: string
  border: string
  text: string
  label: string
} {
  const lower = env.toLowerCase()
  if (lower === 'production' || lower === 'prod') {
    return {
      badge: 'bg-env-prod/15 text-env-prod border-env-prod/30',
      dot: 'bg-env-prod',
      border: 'border-env-prod/35',
      text: 'text-env-prod',
      label: env,
    }
  }
  if (lower === 'staging' || lower === 'stg' || lower === 'qa') {
    return {
      badge: 'bg-env-staging/15 text-env-staging border-env-staging/30',
      dot: 'bg-env-staging',
      border: 'border-env-staging/35',
      text: 'text-env-staging',
      label: env,
    }
  }
  return {
    badge: 'bg-env-dev/15 text-env-dev border-env-dev/30',
    dot: 'bg-env-dev',
    border: 'border-env-dev/35',
    text: 'text-env-dev',
    label: env,
  }
}

export function sortEnvironmentNames(envs: string[]): string[] {
  const priority: Record<string, number> = {
    development: 0,
    dev: 1,
    local: 2,
    qa: 3,
    staging: 4,
    stg: 5,
    uat: 6,
    production: 7,
    prod: 8,
  }
  return [...envs].sort((a, b) => {
    const pa = priority[a.toLowerCase()] ?? 50
    const pb = priority[b.toLowerCase()] ?? 50
    if (pa !== pb) return pa - pb
    return a.localeCompare(b)
  })
}

export function sanitizeRedirectPath(raw: string | null | undefined, fallback = '/'): string {
  if (!raw) return fallback
  const trimmed = raw.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback
  }
  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'https://openbao.local'
    const parsed = new URL(trimmed, base)
    if (parsed.origin !== base) return fallback
    return `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return fallback
  }
}

export function formatFormError(err: unknown): string {
  if (typeof err === 'string') return err
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message
  }
  return String(err)
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (!navigator?.clipboard?.writeText) return false
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
