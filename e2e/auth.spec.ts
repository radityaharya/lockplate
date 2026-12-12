import { expect, test } from '@playwright/test'
import { loginWithToken, loginWithUserpass, signOut, trackPageErrors } from './helpers'

test.describe('Authentication & RBAC guardrails', () => {
  test('redirects unauthenticated visitors to /login and rejects invalid tokens', async ({
    page,
  }) => {
    const assertNoErrors = trackPageErrors(page)

    await page.goto('/apps/secret/payments-api')
    await page.waitForURL(/\/login/)
    expect(page.url()).toContain('redirect=')

    await page.getByRole('tab', { name: 'Token' }).click()
    await page.getByPlaceholder('hvs.…').fill('hvs.invalid-e2e-token')
    await page.getByRole('button', { name: /Sign in/i }).click()

    await expect(page.getByText(/permission denied|invalid|failed|rejected/i)).toBeVisible()
    expect(page.url()).toContain('/login')

    assertNoErrors()
  })

  test('signs in with root token, preserves redirect target, and signs out cleanly', async ({
    page,
  }) => {
    const assertNoErrors = trackPageErrors(page)

    await page.goto('/access')
    await page.waitForURL(/\/login/)

    await page.getByRole('tab', { name: 'Token' }).click()
    await page.getByPlaceholder('hvs.…').fill('dev-root-token')
    await page.getByRole('button', { name: /Sign in/i }).click()

    await page.waitForURL(/\/access/)
    await expect(page.getByRole('heading', { name: 'Access' })).toBeVisible()

    await signOut(page)
    await expect(page.getByRole('tab', { name: 'Token' })).toBeVisible()

    // Protected route must redirect again after sign-out
    await page.goto('/')
    await page.waitForURL(/\/login/)

    assertNoErrors()
  })

  test('authenticates scoped userpass engineer and enforces read-only ACL guardrails', async ({
    page,
  }) => {
    const assertNoErrors = trackPageErrors(page)

    await loginWithUserpass(page, 'engineer', 'openbao-dev')
    await expect(page.getByRole('button', { name: 'Account menu' })).toContainText('engineer')

    // Access -> Policies should surface permission-denied guardrail for developer-standard
    await page.goto('/access?tab=policies')
    await expect(page.getByText(/cannot list/i).first()).toBeVisible()

    // payments-api production should be read-only for developer-standard
    await page.goto('/apps/secret/payments-api')
    await expect(page.getByText('DATABASE_URL')).toBeVisible()
    await expect(page.getByLabel('Read-only').first()).toBeVisible()

    await signOut(page)
    assertNoErrors()
  })

  test('can switch cleanly back to root token after userpass session', async ({ page }) => {
    const assertNoErrors = trackPageErrors(page)

    await loginWithToken(page)
    await expect(page.getByText('payments-api').first()).toBeVisible()

    assertNoErrors()
  })
})
