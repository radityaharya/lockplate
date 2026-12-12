import { useCallback, useMemo, useState } from 'react'
import {
  Check,
  Copy,
  Dices,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { cn, copyToClipboard } from '@/lib/utils'

export type GeneratorPreset = 'hex32' | 'base64url' | 'uuid' | 'password' | 'api_key'

export interface GeneratorOptions {
  preset: GeneratorPreset
  length?: number
  uppercase?: boolean
  lowercase?: boolean
  digits?: boolean
  symbols?: boolean
}

export interface SecretGeneratorPopoverProps {
  onApply: (value: string) => void
  triggerSize?: 'xs' | 'sm' | 'icon-sm'
  align?: 'start' | 'end'
  triggerLabel?: string
}

const UPPERCASE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const LOWERCASE_CHARS = 'abcdefghijklmnopqrstuvwxyz'
const DIGIT_CHARS = '0123456789'
export const SYMBOL_CHARS = '!@#$%^&*()-_=+[]{}|;:,.<>?'
const ALPHANUMERIC_CHARS = `${UPPERCASE_CHARS}${LOWERCASE_CHARS}${DIGIT_CHARS}`

const MIN_PASSWORD_LENGTH = 12
const MAX_PASSWORD_LENGTH = 64
const DEFAULT_PASSWORD_LENGTH = 28
const API_KEY_PREFIX = 'sk_live_'
const API_KEY_BODY_LENGTH = 32

interface PresetDescriptor {
  id: GeneratorPreset
  label: string
  hint: string
}

const PRESETS: readonly PresetDescriptor[] = [
  { id: 'hex32', label: 'Hex 256', hint: '32-byte lowercase hex' },
  { id: 'base64url', label: 'Base64URL', hint: '32 random bytes, URL-safe' },
  { id: 'api_key', label: 'API Key', hint: 'sk_live_ + 32 alnum chars' },
  { id: 'password', label: 'Password', hint: 'Custom length & classes' },
  { id: 'uuid', label: 'UUID v4', hint: 'RFC 4122 random UUID' },
]

function clampPasswordLength(length: number | undefined): number {
  if (length === undefined || !Number.isFinite(length)) {
    return DEFAULT_PASSWORD_LENGTH
  }
  return Math.min(MAX_PASSWORD_LENGTH, Math.max(MIN_PASSWORD_LENGTH, Math.round(length)))
}

function resolvePasswordClasses(options: GeneratorOptions): string[] {
  const useUpper = options.uppercase ?? true
  const useLower = options.lowercase ?? true
  const useDigits = options.digits ?? true
  const useSymbols = options.symbols ?? true

  const classes: string[] = []
  if (useUpper) classes.push(UPPERCASE_CHARS)
  if (useLower) classes.push(LOWERCASE_CHARS)
  if (useDigits) classes.push(DIGIT_CHARS)
  if (useSymbols) classes.push(SYMBOL_CHARS)

  if (classes.length === 0) {
    return [LOWERCASE_CHARS, DIGIT_CHARS]
  }
  return classes
}

/**
 * Unbiased uniform random integer in [0, maxExclusive) using rejection sampling
 * backed exclusively by Web Crypto (`crypto.getRandomValues`).
 */
function randomIntUnbiased(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 1) {
    return 0
  }
  const uint32Range = 0x1_0000_0000
  const limit = uint32Range - (uint32Range % maxExclusive)
  const buf = new Uint32Array(1)

  while (true) {
    crypto.getRandomValues(buf)
    const sample = buf[0] ?? 0
    if (sample < limit) {
      return sample % maxExclusive
    }
  }
}

function randomCharFromAlphabet(alphabet: string): string {
  const index = randomIntUnbiased(alphabet.length)
  return alphabet.charAt(index)
}

function bytesToBase64UrlNoPadding(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function generateCryptoSecret(options: GeneratorOptions): string {
  switch (options.preset) {
    case 'hex32': {
      const bytes = new Uint8Array(32)
      crypto.getRandomValues(bytes)
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
    }

    case 'base64url': {
      const bytes = new Uint8Array(32)
      crypto.getRandomValues(bytes)
      return bytesToBase64UrlNoPadding(bytes)
    }

    case 'uuid': {
      return crypto.randomUUID()
    }

    case 'api_key': {
      const chars: string[] = []
      for (let i = 0; i < API_KEY_BODY_LENGTH; i += 1) {
        chars.push(randomCharFromAlphabet(ALPHANUMERIC_CHARS))
      }
      return `${API_KEY_PREFIX}${chars.join('')}`
    }

    case 'password': {
      const classes = resolvePasswordClasses(options)
      const length = Math.max(clampPasswordLength(options.length), classes.length)
      const combinedPool = classes.join('')
      const chars: string[] = []

      // Guarantee at least one character from every enabled class
      for (const cls of classes) {
        chars.push(randomCharFromAlphabet(cls))
      }

      // Fill remaining characters uniformly from the combined pool
      for (let i = chars.length; i < length; i += 1) {
        chars.push(randomCharFromAlphabet(combinedPool))
      }

      // Unbiased Fisher-Yates shuffle so guaranteed characters are uniformly distributed
      for (let i = chars.length - 1; i > 0; i -= 1) {
        const j = randomIntUnbiased(i + 1)
        const current = chars[i]
        const swap = chars[j]
        if (current !== undefined && swap !== undefined) {
          chars[i] = swap
          chars[j] = current
        }
      }

      return chars.join('')
    }
  }
}

export function estimateEntropyBits(options: GeneratorOptions): number {
  switch (options.preset) {
    case 'hex32':
      return 256
    case 'base64url':
      return 256
    case 'uuid':
      return 122
    case 'api_key':
      return Math.round(API_KEY_BODY_LENGTH * Math.log2(ALPHANUMERIC_CHARS.length))
    case 'password': {
      const classes = resolvePasswordClasses(options)
      const length = Math.max(clampPasswordLength(options.length), classes.length)
      const poolSize = classes.reduce((sum, cls) => sum + cls.length, 0)
      return Math.round(length * Math.log2(Math.max(2, poolSize)))
    }
  }
}

function getEntropyBadgeTone(bits: number): {
  variant: 'success' | 'warning' | 'danger'
  label: string
} {
  if (bits >= 128) return { variant: 'success', label: 'Strong' }
  if (bits >= 80) return { variant: 'warning', label: 'Moderate' }
  return { variant: 'danger', label: 'Weak' }
}

const DEFAULT_OPTIONS: Required<GeneratorOptions> = {
  preset: 'hex32',
  length: DEFAULT_PASSWORD_LENGTH,
  uppercase: true,
  lowercase: true,
  digits: true,
  symbols: true,
}

export function SecretGeneratorPopover({
  onApply,
  triggerSize = 'icon-sm',
  align = 'end',
  triggerLabel,
}: SecretGeneratorPopoverProps) {
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<Required<GeneratorOptions>>(DEFAULT_OPTIONS)
  const [generated, setGenerated] = useState<string>(() => generateCryptoSecret(DEFAULT_OPTIONS))
  const [revealed, setRevealed] = useState(false)
  const [copied, setCopied] = useState(false)

  const entropyBits = useMemo(() => estimateEntropyBits(options), [options])
  const entropyTone = useMemo(() => getEntropyBadgeTone(entropyBits), [entropyBits])

  const activePresetMeta = useMemo(
    () => PRESETS.find((p) => p.id === options.preset) ?? PRESETS[0],
    [options.preset],
  )

  const enabledClassCount = useMemo(() => {
    let count = 0
    if (options.uppercase) count += 1
    if (options.lowercase) count += 1
    if (options.digits) count += 1
    if (options.symbols) count += 1
    return count
  }, [options.digits, options.lowercase, options.symbols, options.uppercase])

  const updateOptions = useCallback((patch: Partial<Required<GeneratorOptions>>) => {
    setOptions((prev) => {
      const next = { ...prev, ...patch }
      setGenerated(generateCryptoSecret(next))
      setCopied(false)
      return next
    })
  }, [])

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      setOpen(nextOpen)
      if (nextOpen) {
        setGenerated(generateCryptoSecret(options))
        setRevealed(false)
        setCopied(false)
      }
    },
    [options],
  )

  const handleRegenerate = useCallback(() => {
    setGenerated(generateCryptoSecret(options))
    setCopied(false)
  }, [options])

  const handleCopyPreview = useCallback(async () => {
    const ok = await copyToClipboard(generated)
    if (!ok) {
      toast.error('Clipboard access denied by browser')
      return
    }
    setCopied(true)
    toast.success('Generated secret copied')
    window.setTimeout(() => setCopied(false), 1500)
  }, [generated])

  const handleApply = useCallback(() => {
    onApply(generated)
    setOpen(false)
  }, [generated, onApply])

  const maskedPreview = useMemo(() => {
    const dotCount = Math.min(36, Math.max(16, generated.length))
    return '•'.repeat(dotCount)
  }, [generated.length])

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size={triggerSize}
            aria-label={triggerLabel ?? 'Generate cryptographic secret'}
            title={triggerLabel ?? 'Generate cryptographic secret'}
            className="border-hairline bg-surface-elevated text-fg-muted hover:border-accent/45 hover:bg-accent-soft/60 hover:text-accent"
          >
            <Dices className="size-3.5" />
            {triggerLabel ? <span>{triggerLabel}</span> : null}
          </Button>
        }
      />

      <PopoverContent align={align} className="w-88 overflow-hidden p-0">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-hairline bg-surface px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex size-7 items-center justify-center rounded-lg border border-accent/30 bg-accent-soft text-accent">
              <Sparkles className="size-3.5" />
            </div>
            <div>
              <div className="text-xs font-semibold tracking-tight text-fg">Secret Generator</div>
              <div className="text-2xs text-fg-subtle">{activePresetMeta?.hint}</div>
            </div>
          </div>

          <Badge variant={entropyTone.variant} className="font-mono tabular-nums">
            <ShieldCheck className="size-3" />~{entropyBits} bits
          </Badge>
        </div>

        <div className="space-y-3.5 p-4">
          {/* Preset selector pills */}
          <div className="space-y-1.5">
            <Label className="text-2xs  text-fg-subtle">Format</Label>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((preset) => {
                const isActive = options.preset === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => updateOptions({ preset: preset.id })}
                    className={cn(
                      'cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
                      isActive
                        ? 'border-accent/55 bg-accent-soft text-accent '
                        : 'border-hairline bg-canvas text-fg-muted hover:border-hairline-strong hover:text-fg',
                    )}
                  >
                    {preset.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Password options */}
          {options.preset === 'password' ? (
            <div className="space-y-3 rounded-lg border border-hairline bg-canvas p-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="secret-gen-length" className="text-xs text-fg-muted">
                    Length
                  </Label>
                  <span className="rounded-md border border-hairline bg-surface-elevated px-1.5 py-0.5 font-mono text-2xs text-fg tabular-nums">
                    {options.length} chars
                  </span>
                </div>
                <input
                  id="secret-gen-length"
                  type="range"
                  min={MIN_PASSWORD_LENGTH}
                  max={MAX_PASSWORD_LENGTH}
                  step={1}
                  value={options.length}
                  onChange={(event) =>
                    updateOptions({ length: clampPasswordLength(Number(event.target.value)) })
                  }
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-surface-hover accent-accent"
                />
                <div className="flex justify-between font-mono text-2xs text-fg-subtle tabular-nums">
                  <span>{MIN_PASSWORD_LENGTH}</span>
                  <span>38</span>
                  <span>{MAX_PASSWORD_LENGTH}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-0.5">
                {(
                  [
                    { key: 'uppercase', label: 'A–Z', name: 'Uppercase' },
                    { key: 'lowercase', label: 'a–z', name: 'Lowercase' },
                    { key: 'digits', label: '0–9', name: 'Digits' },
                    { key: 'symbols', label: '!@#', name: 'Symbols' },
                  ] as const
                ).map((item) => {
                  const checked = options[item.key]
                  const isLastEnabled = checked && enabledClassCount <= 1
                  return (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-2 rounded-lg border border-hairline/80 bg-surface px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <div className="text-2xs font-medium text-fg">{item.name}</div>
                        <div className="font-mono text-2xs text-fg-subtle">{item.label}</div>
                      </div>
                      <Switch
                        size="sm"
                        checked={checked}
                        disabled={isLastEnabled}
                        aria-label={`Include ${item.name}`}
                        onCheckedChange={(nextChecked) => {
                          if (!nextChecked && enabledClassCount <= 1) return
                          updateOptions({ [item.key]: nextChecked })
                        }}
                      />
                    </div>
                  )
                })}
              </div>
            </div>
          ) : null}

          {/* Generated preview */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-2xs  text-fg-subtle">Preview</Label>
              <span className="font-mono text-2xs text-fg-subtle tabular-nums">
                {generated.length} chars · CSPRNG
              </span>
            </div>

            <div className="overflow-hidden rounded-lg border border-hairline bg-canvas">
              <div className="flex items-start justify-between gap-2 p-2.5">
                <code
                  className={cn(
                    'min-w-0 flex-1 font-mono text-xs leading-relaxed break-all select-all',
                    revealed ? 'text-fg' : ' text-fg-muted select-none',
                  )}
                >
                  {revealed ? generated : maskedPreview}
                </code>
                <div className="flex shrink-0 items-center gap-0.5">
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label={revealed ? 'Mask generated secret' : 'Reveal generated secret'}
                    onClick={() => setRevealed((prev) => !prev)}
                  >
                    {revealed ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Copy generated secret"
                    onClick={handleCopyPreview}
                  >
                    {copied ? (
                      <Check className="size-3.5 text-success" />
                    ) : (
                      <Copy className="size-3.5" />
                    )}
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-between gap-2 border-t border-hairline pt-3">
            <Button type="button" variant="secondary" size="sm" onClick={handleRegenerate}>
              <RefreshCw className="size-3.5" />
              Regenerate
            </Button>
            <Button type="button" variant="default" size="sm" onClick={handleApply}>
              <KeyRound className="size-3.5" />
              Apply Secret
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
