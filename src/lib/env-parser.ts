import { z } from 'zod'

export interface EnvParseWarning {
  line: number
  message: string
}

export interface EnvParseResult {
  entries: Record<string, string>
  warnings: EnvParseWarning[]
}

export type ExportFormat = 'dotenv' | 'json' | 'shell'

export function parseDotEnv(input: string): EnvParseResult {
  const entries: Record<string, string> = {}
  const warnings: EnvParseWarning[] = []
  const normalized = input.replace(/\r\n/g, '\n')

  let i = 0
  let line = 1
  const len = normalized.length

  while (i < len) {
    // Skip leading horizontal whitespace
    while (i < len && (normalized[i] === ' ' || normalized[i] === '\t')) i++
    if (i >= len) break

    if (normalized[i] === '\n') {
      i++
      line++
      continue
    }

    // Comment line
    if (normalized[i] === '#') {
      while (i < len && normalized[i] !== '\n') i++
      continue
    }

    const startLine = line
    // Read until '=' or '\n'
    let rawLeft = ''
    while (i < len && normalized[i] !== '=' && normalized[i] !== '\n') {
      rawLeft += normalized[i]
      i++
    }

    if (i >= len || normalized[i] === '\n') {
      if (rawLeft.trim()) {
        warnings.push({ line: startLine, message: `Ignored line without '=': "${rawLeft.trim()}"` })
      }
      if (normalized[i] === '\n') {
        i++
        line++
      }
      continue
    }

    // Consume '='
    i++

    let key = rawLeft.trim()
    if (key.startsWith('export ')) {
      key = key.slice(7).trim()
    }

    if (!key || !/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key)) {
      warnings.push({ line: startLine, message: `Invalid key name "${key || rawLeft.trim()}"` })
    }

    // Skip spaces after '='
    while (i < len && (normalized[i] === ' ' || normalized[i] === '\t')) i++

    let value = ''
    const quote = normalized[i]
    if (quote === '"' || quote === "'" || quote === '`') {
      i++
      let closed = false
      while (i < len) {
        const ch = normalized[i]
        if (quote === '"' && ch === '\\' && i + 1 < len) {
          const next = normalized[i + 1]
          if (next === 'n') value += '\n'
          else if (next === 'r') value += '\r'
          else if (next === 't') value += '\t'
          else if (next === '"' || next === '\\' || next === '$') value += next
          else value += `\\${next}`
          i += 2
          continue
        }
        if (ch === quote) {
          closed = true
          i++
          break
        }
        if (ch === '\n') line++
        value += ch
        i++
      }
      if (!closed) {
        warnings.push({ line: startLine, message: `Unterminated quote for key "${key}"` })
      }
      // Consume trailing inline comment / spaces up to newline
      while (i < len && normalized[i] !== '\n') i++
    } else {
      let rawVal = ''
      while (i < len && normalized[i] !== '\n') {
        if (normalized[i] === '#' && (rawVal.endsWith(' ') || rawVal.endsWith('\t'))) {
          while (i < len && normalized[i] !== '\n') i++
          break
        }
        rawVal += normalized[i]
        i++
      }
      value = rawVal.trimEnd()
    }

    if (key) {
      if (key in entries) {
        warnings.push({
          line: startLine,
          message: `Duplicate key "${key}" overwrote earlier value`,
        })
      }
      entries[key] = value
    }

    if (i < len && normalized[i] === '\n') {
      i++
      line++
    }
  }

  return { entries, warnings }
}

const jsonImportSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
)

export function parseJsonSecrets(input: string): EnvParseResult {
  const parsedJson = JSON.parse(input) as unknown
  const validated = jsonImportSchema.parse(parsedJson)
  const entries: Record<string, string> = {}
  for (const [k, v] of Object.entries(validated)) {
    if (v === null) continue
    entries[k] = typeof v === 'string' ? v : String(v)
  }
  return { entries, warnings: [] }
}

export function detectAndParseSecrets(input: string): {
  format: 'json' | 'dotenv'
  result: EnvParseResult
} {
  const trimmed = input.trim()
  if (trimmed.startsWith('{')) {
    try {
      return { format: 'json', result: parseJsonSecrets(trimmed) }
    } catch {
      // fall back to dotenv
    }
  }
  return { format: 'dotenv', result: parseDotEnv(input) }
}

function formatDotEnvValue(value: string): string {
  const needsQuotes =
    value === '' ||
    value.includes('\n') ||
    value.includes('#') ||
    value.includes(' ') ||
    value.includes('\t') ||
    value.includes('"') ||
    value.includes("'")
  if (!needsQuotes) return value
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
  return `"${escaped}"`
}

const VALID_SHELL_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/

export function serializeSecrets(entries: Record<string, string>, format: ExportFormat): string {
  const keys = Object.keys(entries).sort((a, b) => a.localeCompare(b))
  if (format === 'json') {
    const ordered: Record<string, string> = {}
    for (const k of keys) ordered[k] = entries[k] ?? ''
    return JSON.stringify(ordered, null, 2)
  }
  if (format === 'shell') {
    return keys
      .map((k) => {
        if (!VALID_SHELL_IDENTIFIER.test(k)) {
          const safeName = k.replace(/[\r\n]+/g, ' ').slice(0, 64)
          return `# skipped invalid shell identifier: ${safeName}`
        }
        const val = (entries[k] ?? '').replace(/'/g, `'"'"'`)
        return `export ${k}='${val}'`
      })
      .join('\n')
  }
  return keys
    .map((k) => {
      if (!k || /[=\r\n]/.test(k)) {
        const safeName = k.replace(/[\r\n]+/g, ' ').slice(0, 64)
        return `# skipped invalid dotenv key: ${safeName}`
      }
      return `${k}=${formatDotEnvValue(entries[k] ?? '')}`
    })
    .join('\n')
}

export interface SecretImportDiffItem {
  key: string
  status: 'added' | 'changed' | 'unchanged' | 'removed'
  currentValue?: string
  incomingValue?: string
}

export function diffSecretImport(params: {
  current: Record<string, string>
  incoming: Record<string, string>
  mode: 'merge' | 'replace'
}): SecretImportDiffItem[] {
  const allKeys = new Set([...Object.keys(params.current), ...Object.keys(params.incoming)])
  const items: SecretImportDiffItem[] = []

  for (const key of [...allKeys].sort((a, b) => a.localeCompare(b))) {
    const inCurrent = key in params.current
    const inIncoming = key in params.incoming
    const currentValue = params.current[key]
    const incomingValue = params.incoming[key]

    if (!inCurrent && inIncoming) {
      items.push({ key, status: 'added', incomingValue })
    } else if (inCurrent && inIncoming) {
      if (currentValue === incomingValue) {
        items.push({ key, status: 'unchanged', currentValue, incomingValue })
      } else {
        items.push({ key, status: 'changed', currentValue, incomingValue })
      }
    } else if (inCurrent && !inIncoming && params.mode === 'replace') {
      items.push({ key, status: 'removed', currentValue })
    }
  }

  return items
}
