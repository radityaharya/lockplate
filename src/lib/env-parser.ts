import { z } from 'zod'

export interface EnvParseWarning {
  line: number
  message: string
}

/** An assignment that is present but commented out, e.g. `# OLD_KEY=value`. */
export interface CommentedEnvEntry {
  line: number
  key: string
  value: string
}

export interface EnvParseResult {
  entries: Record<string, string>
  warnings: EnvParseWarning[]
  /** Commented-out assignments, surfaced so the user can opt in to importing them. */
  commented?: CommentedEnvEntry[]
}

export type ExportFormat = 'dotenv' | 'json' | 'shell'

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_.-]*$/
const EXPORT_RE = /^export[ \t]+/
const BRACED_REF_RE = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::?[-=?+][^}]*)?\}/g
/** `# KEY=value` / `#export KEY="v"` — only when the left side is a real key, so prose comments don't match. */
const COMMENTED_ASSIGNMENT_RE = /^#+[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_.-]*)[ \t]*=(.*)$/

const isHSpace = (ch: string | undefined) => ch === ' ' || ch === '\t'

/** Value of a single-line `KEY=value` remainder: strips matching quotes or an inline comment. */
function parseSingleLineValue(raw: string): string {
  const v = raw.trim()
  const q = v[0]
  if ((q === '"' || q === "'" || q === '`') && v.length > 1) {
    const close = v.indexOf(q, 1)
    if (close > 0) return v.slice(1, close)
  }
  const hash = v.search(/[ \t]#/)
  return (hash >= 0 ? v.slice(0, hash) : v).trimEnd()
}

/**
 * Parse a `.env` file. Follows dotenv semantics with defensive recovery:
 *  - `#` lines are comments; commented-out assignments are reported in `commented`.
 *  - `export KEY=v`, `KEY: v`, CRLF / CR line endings and a UTF-8 BOM are accepted.
 *  - Double quotes support escapes and multi-line values; single quotes are literal.
 *  - Unquoted values end at an inline comment (`#` preceded by whitespace).
 *  - Invalid keys are skipped (never imported) with a warning.
 *  - An unterminated quote only affects its own line instead of swallowing the rest of the file.
 */
export function parseDotEnv(input: string): EnvParseResult {
  const entries: Record<string, string> = {}
  const warnings: EnvParseWarning[] = []
  const commented: CommentedEnvEntry[] = []
  const src = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const len = src.length

  let i = 0
  let line = 1

  const lineEnd = (from: number) => {
    const nl = src.indexOf('\n', from)
    return nl === -1 ? len : nl
  }
  const nextLine = (from: number) => {
    const end = lineEnd(from)
    i = end < len ? end + 1 : len
    line++
  }

  while (i < len) {
    while (i < len && isHSpace(src[i])) i++
    if (i >= len) break
    if (src[i] === '\n') {
      nextLine(i)
      continue
    }

    const startLine = line
    const end = lineEnd(i)
    const physical = src.slice(i, end)

    // ----- comment line (maybe a commented-out assignment)
    if (physical.startsWith('#')) {
      const m = COMMENTED_ASSIGNMENT_RE.exec(physical)
      if (m?.[1]) {
        commented.push({ line: startLine, key: m[1], value: parseSingleLineValue(m[2] ?? '') })
      }
      nextLine(i)
      continue
    }

    // ----- find separator: '=' normally, or ': ' (YAML-ish dotenv) when it comes first
    const eq = physical.indexOf('=')
    const colon = physical.search(/:[ \t]/)
    const useColon = colon >= 0 && (eq === -1 || colon < eq)
    const sepAt = useColon ? colon : eq
    if (sepAt === -1) {
      warnings.push({ line: startLine, message: `Ignored line without '=': "${physical.trim()}"` })
      nextLine(i)
      continue
    }

    let key = physical.slice(0, sepAt).trim().replace(EXPORT_RE, '').trim()
    const keyValid = KEY_RE.test(key)
    if (useColon && !keyValid) {
      // `foo bar: baz` is prose, not a colon assignment.
      warnings.push({ line: startLine, message: `Ignored line without '=': "${physical.trim()}"` })
      nextLine(i)
      continue
    }
    if (!keyValid) {
      warnings.push({
        line: startLine,
        message: `Skipped invalid key name "${key || physical.slice(0, sepAt).trim()}"`,
      })
    }

    // ----- value
    i += sepAt + 1
    let sawSpace = false
    while (i < len && isHSpace(src[i])) {
      i++
      sawSpace = true
    }

    let value = ''
    const quote = src[i]
    if (quote === '"' || quote === "'" || quote === '`') {
      // Scan for the closing quote (may span lines).
      let j = i + 1
      let buf = ''
      let closed = false
      let linesSpanned = 0
      while (j < len) {
        const ch = src[j]!
        if (quote === '"' && ch === '\\' && j + 1 < len) {
          const next = src[j + 1]!
          if (next === 'n') buf += '\n'
          else if (next === 'r') buf += '\r'
          else if (next === 't') buf += '\t'
          else if (next === '"' || next === '\\' || next === '$') buf += next
          else buf += `\\${next}`
          j += 2
          continue
        }
        if (ch === quote) {
          closed = true
          j++
          break
        }
        if (ch === '\n') linesSpanned++
        buf += ch
        j++
      }

      if (closed) {
        value = buf
        line += linesSpanned
        const rest = src.slice(j, lineEnd(j))
        const trimmedRest = rest.trim()
        if (trimmedRest && !trimmedRest.startsWith('#')) {
          warnings.push({
            line: line,
            message: `Ignored text after closing quote for "${key}": "${trimmedRest}"`,
          })
        }
        i = j
        nextLine(i)
      } else {
        // Recover: skip just this line (never import a half-quoted value, never swallow the file).
        warnings.push({
          line: startLine,
          message: `Skipped "${key}": unterminated quote — close it or remove the quote`,
        })
        nextLine(i)
        continue
      }
    } else {
      const rest = src.slice(i, lineEnd(i))
      // `KEY= # note` → empty; `KEY=a #note` → "a"; `KEY=a#b` → "a#b"
      if (rest.startsWith('#') && sawSpace) {
        value = ''
      } else {
        const hash = rest.search(/[ \t]#/)
        value = (hash >= 0 ? rest.slice(0, hash) : rest).trimEnd()
      }
      nextLine(i)
    }

    if (!keyValid) continue

    if (quote !== "'") {
      const refs = [...value.matchAll(BRACED_REF_RE)].map((m) => m[1])
      if (refs.length > 0) {
        warnings.push({
          line: startLine,
          message: `"${key}" references ${refs.map((r) => '${' + r + '}').join(', ')} — imported literally, not expanded`,
        })
      }
    }

    if (key in entries) {
      warnings.push({ line: startLine, message: `Duplicate key "${key}" overwrote earlier value` })
    }
    entries[key] = value
  }

  return commented.length > 0 ? { entries, warnings, commented } : { entries, warnings }
}

const jsonImportSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
)

/** Strict flat-JSON parser (throws on nested values or non-objects). */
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

/** Lenient JSON import: nested objects/arrays are kept as JSON text with a warning. */
function parseJsonLenient(value: unknown): EnvParseResult {
  const warnings: EnvParseWarning[] = []
  const entries: Record<string, string> = {}
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    warnings.push({
      line: 1,
      message: 'JSON must be an object of KEY: value pairs — nothing imported',
    })
    return { entries, warnings }
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === null || v === undefined) continue
    if (!KEY_RE.test(k)) {
      warnings.push({ line: 1, message: `Skipped invalid key name "${k}"` })
      continue
    }
    if (typeof v === 'object') {
      entries[k] = JSON.stringify(v)
      warnings.push({ line: 1, message: `"${k}" is nested — stored as JSON text` })
    } else {
      entries[k] = String(v)
    }
  }
  return { entries, warnings }
}

export function detectAndParseSecrets(input: string): {
  format: 'json' | 'dotenv'
  result: EnvParseResult
} {
  const trimmed = input.replace(/^\uFEFF/, '').trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let parsed: unknown
    let ok = false
    try {
      parsed = JSON.parse(trimmed)
      ok = true
    } catch {
      // not JSON — fall back to dotenv below
    }
    if (ok) return { format: 'json', result: parseJsonLenient(parsed) }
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

export interface ExpandEnvResult {
  entries: Record<string, string>
  expandedKeys: string[]
  unresolved: Array<{ key: string; ref: string }>
}

const EXPAND_REF_RE = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?:(:?-)([^}]*))?\}/g

/**
 * Expand `${VAR}` and `${VAR:-default}` / `${VAR-default}` references across parsed entries,
 * falling back to existing target-environment values when not present in the incoming file.
 * Circular references are detected and left unexpanded.
 */
export function expandEnvReferences(
  entries: Record<string, string>,
  fallback: Record<string, string> = {},
): ExpandEnvResult {
  const resolved: Record<string, string> = {}
  const expandedSet = new Set<string>()
  const unresolved: Array<{ key: string; ref: string }> = []
  const unresolvedSeen = new Set<string>()

  const resolveKey = (key: string, stack: Set<string>): string | undefined => {
    if (key in resolved) return resolved[key]
    if (!(key in entries)) return fallback[key]
    if (stack.has(key)) return entries[key]

    const raw = entries[key] ?? ''
    stack.add(key)
    let changed = false
    const out = raw.replace(
      EXPAND_REF_RE,
      (match: string, refName: string, op?: string, defVal?: string) => {
        if (stack.has(refName)) {
          const sig = `${key}:${refName}`
          if (!unresolvedSeen.has(sig)) {
            unresolvedSeen.add(sig)
            unresolved.push({ key, ref: refName })
          }
          return match
        }
        const looked = resolveKey(refName, stack)
        if (looked !== undefined && (op !== ':-' || looked !== '')) {
          changed = true
          return looked
        }
        if (op === ':-' || op === '-') {
          changed = true
          return defVal ?? ''
        }
        const sig = `${key}:${refName}`
        if (!unresolvedSeen.has(sig)) {
          unresolvedSeen.add(sig)
          unresolved.push({ key, ref: refName })
        }
        return match
      },
    )
    stack.delete(key)
    if (changed) expandedSet.add(key)
    resolved[key] = out
    return out
  }

  for (const key of Object.keys(entries)) {
    resolveKey(key, new Set())
  }

  return {
    entries: resolved,
    expandedKeys: [...expandedSet].sort((a, b) => a.localeCompare(b)),
    unresolved,
  }
}

export interface SerializeSecretsOptions {
  /** Optional per-key descriptions emitted as `#` comments in `.env` and `shell` formats. */
  comments?: Record<string, string>
}

export function serializeSecrets(
  entries: Record<string, string>,
  format: ExportFormat,
  options?: SerializeSecretsOptions,
): string {
  const keys = Object.keys(entries).sort((a, b) => a.localeCompare(b))
  const comments = options?.comments
  if (format === 'json') {
    const ordered: Record<string, string> = {}
    for (const k of keys) ordered[k] = entries[k] ?? ''
    return JSON.stringify(ordered, null, 2)
  }
  const formatCommentLines = (key: string): string => {
    const raw = comments?.[key]?.trim()
    if (!raw) return ''
    return (
      raw
        .split(/\r?\n/)
        .map((line) => `# ${line.trim()}`)
        .join('\n') + '\n'
    )
  }
  if (format === 'shell') {
    return keys
      .map((k) => {
        if (!VALID_SHELL_IDENTIFIER.test(k)) {
          const safeName = k.replace(/[\r\n]+/g, ' ').slice(0, 64)
          return `# skipped invalid shell identifier: ${safeName}`
        }
        const val = (entries[k] ?? '').replace(/'/g, `'"'"'`)
        return `${formatCommentLines(k)}export ${k}='${val}'`
      })
      .join('\n')
  }
  return keys
    .map((k) => {
      if (!k || /[=\r\n]/.test(k)) {
        const safeName = k.replace(/[\r\n]+/g, ' ').slice(0, 64)
        return `# skipped invalid dotenv key: ${safeName}`
      }
      return `${formatCommentLines(k)}${k}=${formatDotEnvValue(entries[k] ?? '')}`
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
