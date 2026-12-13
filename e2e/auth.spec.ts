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
    // A scoped identity over loopback has nothing to warn about.
    await expect(page.locator('[data-risk]')).toHaveCount(0)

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

  test('warns about root and well-known tokens, and lets the warning be dismissed', async ({
    page,
  }) => {
    const assertNoErrors = trackPageErrors(page)

    await loginWithToken(page, 'dev-root-token')

    const defaultToken = page.locator('[data-risk="default-token"]')
    const rootToken = page.locator('[data-risk="root-token"]')
    await expect(defaultToken).toContainText('well-known default token')
    await expect(rootToken).toContainText('root token')

    await defaultToken.getByRole('button', { name: /Dismiss/ }).click()
    await expect(defaultToken).toHaveCount(0)
    await expect(rootToken).toBeVisible()

    assertNoErrors()
  })

  test('hides the OpenBao legacy UI link unless the deployment opts in', async ({ page }) => {
    const configLoaded = page.waitForResponse('**/runtime-config.json')
    await page.goto('/login')
    await configLoaded
    await expect(page.getByRole('link', { name: 'Unwrap share link' })).toBeVisible()
    await expect(page.getByRole('link', { name: /legacy ui/i })).toHaveCount(0)
  })
})

// Only meaningful against the production nginx container (E2E_BASE_URL); `vite preview`
// has no proxy rules to assert on.
test.describe('Production proxy hardening', () => {
  test.skip(!process.env.E2E_BASE_URL, 'requires the production container')

  test('serves security headers and a closed legacy UI by default', async ({ request }) => {
    const home = await request.get('/')
    expect(home.headers()['permissions-policy']).toContain('camera=()')
    expect(home.headers()['cross-origin-opener-policy']).toBe('same-origin')
    expect(home.headers()['x-frame-options']).toBe('DENY')

    const tls = await request.get('/', { headers: { 'X-Forwarded-Proto': 'https' } })
    expect(tls.headers()['strict-transport-security']).toContain('max-age=')

    expect((await request.get('/legacy-ui/')).status()).toBe(404)

    const config = await request.get('/runtime-config.json')
    expect(config.headers()['cache-control']).toBe('no-store')
    expect(await config.json()).toEqual({ legacyUi: false })
  })
})
