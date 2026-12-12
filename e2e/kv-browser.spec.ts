import { expect, test } from '@playwright/test'
import { deleteKvSecretMetadata, loginWithToken, trackPageErrors } from './helpers'

test.describe('KV v2 Tree Browser CRUD', () => {
  test('browses seeded folders, creates a secret, persists on reload, and deletes it', async ({
    page,
  }) => {
    const assertNoErrors = trackPageErrors(page)
    const secretPath = `e2e-browser-${Date.now()}`

    try {
      await loginWithToken(page)
      await page.goto('/kv/secret/browse')

      await expect(page.getByText('payments-api/')).toBeVisible()

      // Create a new secret via the New secret dialog
      await page.getByRole('button', { name: 'New secret' }).first().click()
      await expect(page.getByRole('heading', { name: 'New secret' })).toBeVisible()

      await page.getByPlaceholder('payments-api/staging').fill(secretPath)
      await page.getByLabel('New key name').first().fill('API_ENDPOINT')
      await page.getByLabel('New key value').first().fill('https://e2e.internal.local')
      await page.getByRole('button', { name: 'Create secret' }).click()

      await expect(page.getByText('API_ENDPOINT')).toBeVisible()

      // Reload to verify real OpenBao persistence
      await page.reload()
      await expect(page.getByText('API_ENDPOINT')).toBeVisible()

      // Delete secret via actions menu
      await page.getByRole('button', { name: 'More actions for this secret' }).click()
      await page.getByRole('menuitem', { name: 'Delete secret' }).click()
      await expect(page.getByText('Delete secret?')).toBeVisible()
      await page.getByRole('button', { name: 'Delete secret' }).click()

      await expect(page.getByText('API_ENDPOINT')).not.toBeVisible()
    } finally {
      await deleteKvSecretMetadata('secret', secretPath)
    }

    assertNoErrors()
  })
})
