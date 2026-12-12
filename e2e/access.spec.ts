import { expect, test } from '@playwright/test'
import { deletePolicy, loginWithToken, trackPageErrors } from './helpers'

test.describe('Access Control (Token, Capabilities, Policies, Identities, Auth, Mounts)', () => {
  test('inspects token, checks capabilities, performs ACL policy CRUD, and views mounts', async ({
    page,
  }) => {
    const assertNoErrors = trackPageErrors(page)
    const policyName = `e2e-ui-policy-${Date.now()}`

    try {
      await loginWithToken(page)
      await page.goto('/access')

      // Token tab
      await expect(page.getByRole('tab', { name: 'Token' })).toHaveAttribute(
        'aria-selected',
        'true',
      )
      await expect(page.getByText('root').first()).toBeVisible()

      // Capabilities tab
      await page.getByRole('tab', { name: 'Capabilities' }).click()
      await page.locator('input, textarea').first().fill('secret/data/payments-api/development')
      await page.getByRole('button', { name: 'Check' }).click()
      await expect(page.getByText('secret/data/payments-api/development').first()).toBeVisible()

      // Policies tab: create -> verify -> delete
      await page.getByRole('tab', { name: 'Policies' }).click()
      await expect(page.locator('table').getByText('default', { exact: true })).toBeVisible()

      await page.getByRole('button', { name: 'New policy' }).click()
      await page.getByPlaceholder('payments-readonly').fill(policyName)
      await page.getByRole('button', { name: 'Create policy' }).click()

      await expect(page.getByText(`Created policy ${policyName}`)).toBeVisible()
      await expect(page.getByText(policyName).first()).toBeVisible()

      // Delete the exact temporary policy via its row action button
      await page.getByRole('button', { name: `Delete ${policyName}` }).click()
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: /Delete/i })
        .click()
      await expect(page.locator('table').getByText(policyName, { exact: true })).not.toBeVisible()

      // Identities, Auth methods, Mounts tabs render cleanly
      await page.getByRole('tab', { name: 'Identities' }).click()
      await expect(page.getByRole('tab', { name: 'Identities' })).toHaveAttribute(
        'aria-selected',
        'true',
      )

      await page.getByRole('tab', { name: 'Auth methods' }).click()
      await expect(page.getByText('userpass/').first()).toBeVisible()

      await page.getByRole('tab', { name: 'Mounts' }).click()
      const mountsPanel = page.getByRole('tabpanel', { name: 'Mounts' })
      await expect(mountsPanel.getByText('secret/', { exact: true })).toBeVisible()
      await expect(mountsPanel.getByText('transit/', { exact: true })).toBeVisible()
    } finally {
      await deletePolicy(policyName)
    }

    assertNoErrors()
  })
})
