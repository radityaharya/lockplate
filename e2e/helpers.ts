import { expect, type Page } from '@playwright/test'

export const BAO_ADDR = (process.env.OPENBAO_URL ?? 'http://127.0.0.1:8200').replace(/\/$/, '')
export const ROOT_TOKEN = process.env.OPENBAO_TOKEN ?? 'dev-root-token'

/**
 * Tracks uncaught page errors during a test and fails if any occurred.
 */
export function trackPageErrors(page: Page): () => void {
  const errors: string[] = []
  page.on('pageerror', (err) => {
    errors.push(err.message)
  })
  return () => {
    expect(errors, `Uncaught page errors:\n${errors.join('\n')}`).toEqual([])
  }
}

export async function loginWithToken(page: Page, token = ROOT_TOKEN): Promise<void> {
  await page.goto('/login')
  await page.getByRole('tab', { name: 'Token' }).click()
  await page.getByPlaceholder('hvs.…').fill(token)
  await page.getByRole('button', { name: /Sign in/i }).click()
  await page.waitForURL((url) => !url.pathname.startsWith('/login'))
}

export async function loginWithUserpass(
  page: Page,
  username: string,
  password: string,
): Promise<void> {
  await page.goto('/login')
  await page.getByRole('tab', { name: 'User' }).click()
  const panel = page.getByRole('tabpanel', { name: 'User' })
  await panel.getByLabel('Username').fill(username)
  await panel.getByLabel('Password', { exact: true }).fill(password)
  await panel.getByRole('button', { name: /Sign in/i }).click()
  await page.waitForURL((url) => !url.pathname.startsWith('/login'))
}

export async function signOut(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await page.waitForURL((url) => url.pathname.startsWith('/login'))
}

export async function baoApiRequest(
  path: string,
  init: RequestInit = {},
  token = ROOT_TOKEN,
): Promise<Response> {
  const clean = path.replace(/^\/+/, '')
  return fetch(`${BAO_ADDR}/v1/${clean}`, {
    ...init,
    headers: {
      'X-Vault-Token': token,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  })
}

export async function deleteKvSecretMetadata(mount: string, subPath: string): Promise<void> {
  await baoApiRequest(`${mount}/metadata/${subPath}`, { method: 'DELETE' }).catch(() => {})
}

export async function deletePolicy(name: string): Promise<void> {
  await baoApiRequest(`sys/policies/acl/${encodeURIComponent(name)}`, {
    method: 'DELETE',
  }).catch(() => {})
}
