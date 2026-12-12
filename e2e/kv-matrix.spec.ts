import { expect, test } from '@playwright/test'
import { baoApiRequest, deleteKvSecretMetadata, loginWithToken, trackPageErrors } from './helpers'

test.describe('KV v2 Multi-Environment Matrix, Shared Inheritance, Import & One-Time Share', () => {
  test('renders seeded matrix + inherited shared/dwh keys and explores all workspace tabs', async ({
    page,
  }) => {
    const assertNoErrors = trackPageErrors(page)
    await loginWithToken(page)
    await page.goto('/apps/secret/payments-api')

    await expect(page.getByRole('heading', { name: 'payments-api' })).toBeVisible()
    await expect(page.getByText('DATABASE_URL')).toBeVisible()
    // Inherited key from linked shared/dwh bundle
    await expect(page.getByText('DWH_HOST')).toBeVisible()

    // Verify all secondary workspace tabs load cleanly
    for (const tabName of ['Compare', 'History', 'Activity', 'Insights', 'Settings']) {
      await page.getByRole('tab', { name: tabName }).click()
      await expect(page.getByRole('tab', { name: tabName })).toHaveAttribute(
        'aria-selected',
        'true',
      )
    }

    await page.getByRole('tab', { name: 'Secrets' }).click()
    assertNoErrors()
  })

  test('stages a new secret, commits with atomic CAS, persists across reload, and cleans up', async ({
    page,
  }) => {
    const assertNoErrors = trackPageErrors(page)
    const testKey = `E2E_MATRIX_KEY_${Date.now()}`
    const testValue = 'matrix-e2e-value-42'

    await loginWithToken(page)
    await page.goto('/apps/secret/payments-api')
    await expect(page.getByText('DATABASE_URL')).toBeVisible()

    // Add a new secret in the inline draft row (development only)
    await page.getByRole('button', { name: 'New secret' }).first().click()
    await page.getByLabel('New key name').fill(testKey)

    // Uncheck staging & production so we only touch development
    const stagingBox = page.getByLabel('Include staging')
    if (await stagingBox.isChecked()) await stagingBox.click()
    const prodBox = page.getByLabel('Include production')
    if (await prodBox.isChecked()) await prodBox.click()

    await page.getByLabel('Value in development').fill(testValue)
    await page.getByLabel('Value in development').press('Enter')

    // Staged changes dock appears -> Review & commit
    await expect(page.getByText(/staged/i).first()).toBeVisible()
    await page.getByRole('button', { name: /Review/i }).click()
    await expect(page.getByText('Review changes')).toBeVisible()
    await page.getByRole('button', { name: /Commit/i }).click()

    await expect(page.getByText(/Committed to 1 environment/i)).toBeVisible()

    // Reload to verify real OpenBao persistence
    await page.reload()
    await page.getByLabel('Search keys or values').fill(testKey)
    await expect(page.getByText(testKey).first()).toBeVisible()

    // Clean up via row detail panel -> delete key
    await page.getByText(testKey).first().click()
    const deleteBtn = page.getByRole('button', { name: /Delete/i }).first()
    if (await deleteBtn.isVisible()) {
      await deleteBtn.click()
      const reviewBtn = page.getByRole('button', { name: /Review/i })
      if (await reviewBtn.isVisible()) {
        await reviewBtn.click()
        await page.getByRole('button', { name: /Commit/i }).click()
        await expect(page.getByText(/Committed to/i)).toBeVisible()
      }
    }

    assertNoErrors()
  })

  test('imports .env secrets into a temporary app via Import .env dialog', async ({ page }) => {
    const assertNoErrors = trackPageErrors(page)
    const tempApp = `e2e-import-${Date.now()}`

    try {
      const seedRes = await baoApiRequest(`secret/data/${tempApp}/development`, {
        method: 'POST',
        body: JSON.stringify({ data: { SEED_KEY: 'initial' }, options: { cas: 0 } }),
      })
      expect(seedRes.ok).toBe(true)

      await loginWithToken(page)
      await page.goto(`/apps/secret/${tempApp}`)
      await expect(page.getByText('SEED_KEY')).toBeVisible()

      await page.getByRole('button', { name: 'Application actions' }).click()
      await page.getByRole('menuitem', { name: /Import \.env/i }).click()

      const dialog = page.getByRole('dialog')
      const textarea = dialog.locator('textarea').first()
      await expect(textarea).toBeVisible()
      await textarea.fill('IMPORTED_HOST=db.internal.local\nIMPORTED_PORT=5432\n')

      const mergeBtn = dialog.getByRole('button', { name: /Merge 2 keys/i })
      await expect(mergeBtn).toBeEnabled()
      await mergeBtn.click()

      await expect(page.getByText('IMPORTED_HOST')).toBeVisible()
    } finally {
      await deleteKvSecretMetadata('secret', `${tempApp}/development`)
    }

    assertNoErrors()
  })

  test('creates a one-time /unwrap#token=... share link and consumes it once in a clean browser context', async ({
    page,
    browser,
  }) => {
    const assertNoErrors = trackPageErrors(page)
    await loginWithToken(page)
    await page.goto('/apps/secret/payments-api')
    await expect(page.getByText('DATABASE_URL')).toBeVisible()

    // Open Share popover, pick DATABASE_URL, and create a one-time wrapped share
    await page.getByRole('button', { name: /^Share$/i }).click()
    await page.locator('label').filter({ hasText: 'DATABASE_URL' }).first().click()
    const createShareBtn = page.getByRole('button', { name: /Create share \(1\)/i })
    await expect(createShareBtn).toBeEnabled()
    await createShareBtn.click()

    // Extract the generated /unwrap#token=... link from the rendered input/code block
    const shareLinkLocator = page.locator('input[readonly], code, pre').filter({
      hasText: /\/unwrap#token=/,
    })
    let shareUrl = ''
    if ((await shareLinkLocator.count()) > 0) {
      const text = (await shareLinkLocator.first().textContent()) ?? ''
      const match = text.match(/https?:\/\/[^\s"']+\/unwrap#token=[^\s"']+/)
      shareUrl = match?.[0] ?? ''
    }
    if (!shareUrl) {
      const readonlyInputs = page.locator('input[readonly]')
      const count = await readonlyInputs.count()
      for (let i = 0; i < count; i++) {
        const val = await readonlyInputs.nth(i).inputValue()
        if (val.includes('/unwrap#token=')) {
          shareUrl = val
          break
        }
      }
    }
    expect(shareUrl).toContain('/unwrap#token=')

    // Open the share link in a completely unauthenticated browser context
    const anonContext = await browser.newContext()
    const anonPage = await anonContext.newPage()
    try {
      await anonPage.goto(shareUrl)
      await expect(anonPage.getByRole('heading', { name: 'Unwrap shared secret' })).toBeVisible()

      await anonPage.getByRole('button', { name: /Unwrap/i }).click()
      await expect(anonPage.getByText('DATABASE_URL')).toBeVisible()

      // Second visit in a fresh tab must report consumed/expired
      const secondPage = await anonContext.newPage()
      await secondPage.goto(shareUrl)
      await expect(
        secondPage.getByText(/expired|consumed|not valid|already/i).first(),
      ).toBeVisible()
    } finally {
      await anonContext.close()
    }

    assertNoErrors()
  })
})
