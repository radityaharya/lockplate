import { formatDuration } from '@/lib/utils'

export function formatFieldError(err: unknown): string {
  if (typeof err === 'string') return err
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message
  }
  return String(err)
}

export function formatTtlValue(ttl: number | string | undefined): string {
  if (ttl === undefined || ttl === null || ttl === '') return 'Default'
  if (typeof ttl === 'number') {
    if (ttl <= 0) return 'Default'
    // formatDuration emits a trailing zero unit ("7d 0h"); drop it for TTLs.
    return formatDuration(ttl).replace(/ 0[smhd]$/, '')
  }
  return ttl
}

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/x-pem-file;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function yesNo(value: boolean | undefined): string {
  return value ? 'Yes' : 'No'
}
