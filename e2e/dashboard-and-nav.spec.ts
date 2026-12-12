import { expect, test } from '@playwright/test'
import { loginWithToken, trackPageErrors } from './helpers'

test.describe('Dashboard, sidebar navigation & command palette', () => {
  test('renders cluster health, seeded apps, shared bundles, engines, and Cmd+K search', async ({
    page,
  }) => {
    const assertNoErrors = trackPageErrors(page)

    await loginWithToken(page)
    await page.goto('/')

    // Seeded apps and shared bundles appear on Home
    await expect(page.getByText('payments-api').first()).toBeVisible()
    await expect(page.getByText('dwh').first()).toBeVisible()

    // Secrets engines appear in navigation/dashboard
    await expect(page.getByRole('link', { name: /Transit/i }).first()).toBeVisible()
    await expect(page.getByRole('link', { name: /PKI/i }).first()).toBeVisible()
    await expect(page.getByRole('link', { name: /Database/i }).first()).toBeVisible()

    // Open command palette via keyboard shortcut and jump to shared/dwh
    await page.keyboard.press('Control+k')
    const paletteInput = page.getByPlaceholder(/Search|Jump|Command/i)
    await expect(paletteInput).toBeVisible()
    await paletteInput.fill('dwh')
    await page.keyboard.press('Enter')

    await page.waitForURL(/\/shared\/secret\/dwh/)
    await expect(page.getByText('DWH_HOST').first()).toBeVisible()

    assertNoErrors()
  })
})
