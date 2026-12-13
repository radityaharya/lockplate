import { describe, expect, test } from 'bun:test'
import { DEFAULT_RUNTIME_CONFIG, parseRuntimeConfig } from './runtime-config'

describe('parseRuntimeConfig', () => {
  test('enables the legacy UI only for an explicit boolean true', () => {
    expect(parseRuntimeConfig({ legacyUi: true })).toEqual({ legacyUi: true })
    expect(parseRuntimeConfig({ legacyUi: false })).toEqual({ legacyUi: false })
  })

  test('falls back to the safe default for anything else', () => {
    const malformed: unknown[] = [
      { legacyUi: 'true' },
      { legacyUi: 1 },
      {},
      null,
      undefined,
      'oops',
      [],
    ]
    for (const raw of malformed) {
      expect(parseRuntimeConfig(raw)).toEqual(DEFAULT_RUNTIME_CONFIG)
    }
  })

  test('ships with the legacy UI disabled', () => {
    expect(DEFAULT_RUNTIME_CONFIG.legacyUi).toBe(false)
  })
})
