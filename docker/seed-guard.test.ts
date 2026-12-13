import { describe, expect, test } from 'bun:test'
import { isLoopbackAddress, seedTargetProblem } from './seed-guard'

describe('isLoopbackAddress', () => {
  test.each([
    'http://127.0.0.1:8200',
    'http://localhost:8200',
    'http://[::1]:8200',
    'http://127.1.2.3:8200',
  ])('accepts %s', (addr) => {
    expect(isLoopbackAddress(addr)).toBe(true)
  })

  test.each([
    'https://bao.example.com',
    'http://10.0.0.5:8200',
    'http://openbao:8200',
    'http://127.0.0.1.evil.example:8200',
    'not a url',
  ])('rejects %s', (addr) => {
    expect(isLoopbackAddress(addr)).toBe(false)
  })
})

describe('seedTargetProblem', () => {
  test('allows loopback targets', () => {
    expect(seedTargetProblem('http://127.0.0.1:8200', {})).toBeNull()
  })

  test('refuses remote targets by default', () => {
    expect(seedTargetProblem('https://bao.example.com', {})).toContain('Refusing to seed')
  })

  test('allows remote targets only with the explicit override', () => {
    expect(
      seedTargetProblem('https://bao.example.com', { LOCKPLATE_ALLOW_REMOTE_SEED: '1' }),
    ).toBeNull()
    expect(
      seedTargetProblem('https://bao.example.com', { LOCKPLATE_ALLOW_REMOTE_SEED: 'yes' }),
    ).not.toBeNull()
  })
})
