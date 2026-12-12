/** Serials run ~59 chars; keep both ends visible so rows stay scannable. */
export function middleTruncate(value: string, max = 24): string {
  if (value.length <= max) return value
  const head = Math.ceil((max - 1) / 2)
  const tail = max - 1 - head
  return `${value.slice(0, head)}…${value.slice(value.length - tail)}`
}

export function relativeExpiry(notAfter: Date, nowMs: number): string {
  const diffMs = notAfter.getTime() - nowMs
  const absSeconds = Math.abs(Math.floor(diffMs / 1000))
  const days = Math.floor(absSeconds / 86400)
  const hours = Math.floor((absSeconds % 86400) / 3600)
  const label =
    days >= 365
      ? `${Math.floor(days / 365)}y`
      : days >= 30
        ? `${Math.floor(days / 30)}mo`
        : days >= 1
          ? `${days}d`
          : hours >= 1
            ? `${hours}h`
            : `${Math.max(0, Math.floor(absSeconds / 60))}m`
  return diffMs < 0 ? `Expired ${label} ago` : `Expires in ${label}`
}

export function expiryTone(notAfter: Date, nowMs: number): string {
  const diffMs = notAfter.getTime() - nowMs
  // Red only when expiry (or time already) is under an hour away; amber
  // for the final day. Everything further out stays muted.
  if (diffMs < 60 * 60 * 1000) return 'text-danger'
  if (diffMs < 24 * 60 * 60 * 1000) return 'text-warning'
  return 'text-fg-muted'
}
