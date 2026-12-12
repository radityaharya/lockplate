import { expect, test } from '@playwright/test'
import { loginWithToken, trackPageErrors } from './helpers'

test.describe('Secrets Engines (Transit, PKI, Database)', () => {
  test('Transit: encrypts and decrypts round-trip with app-pii and computes HMAC', async ({
    page,
  }) => {
    const assertNoErrors = trackPageErrors(page)
    const secretMessage = `e2e-transit-plaintext-${Date.now()}`

    await loginWithToken(page)
    await page.goto('/engines/transit/transit')

    await expect(page.getByText('app-pii').first()).toBeVisible()
    await page
      .getByRole('button', { name: /app-pii/i })
      .first()
      .click()

    // Encrypt tab
    await page.getByRole('tab', { name: 'Encrypt' }).click()
    await page.locator('textarea').first().fill(secretMessage)
    await page.getByRole('button', { name: 'Encrypt payload' }).click()

    const cipherBlock = page
      .locator('pre, code')
      .filter({ hasText: /vault:v\d+:/ })
      .first()
    await expect(cipherBlock).toBeVisible()
    const ciphertext = ((await cipherBlock.textContent()) ?? '').trim()
    expect(ciphertext).toMatch(/^vault:v\d+:/)

    // Switch to Decrypt tab & paste ciphertext
    await page.getByRole('tab', { name: 'Decrypt' }).click()
    await page.locator('textarea').first().fill(ciphertext)
    await page.getByRole('button', { name: 'Decrypt ciphertext' }).click()

    await expect(page.getByText(secretMessage)).toBeVisible()

    // HMAC tab
    await page.getByRole('tab', { name: 'HMAC' }).click()
    await page.locator('textarea').first().fill('hmac-check-payload')
    await page.getByRole('button', { name: 'Generate HMAC' }).click()
    await expect(
      page
        .locator('pre, code')
        .filter({ hasText: /vault:v\d+:/ })
        .first(),
    ).toBeVisible()

    assertNoErrors()
  })

  test('PKI: issues a leaf certificate on internal-services and revokes it cleanly', async ({
    page,
  }) => {
    const assertNoErrors = trackPageErrors(page)
    const commonName = `e2e-${Date.now()}.internal.local`

    await loginWithToken(page)
    await page.goto('/engines/pki/pki?tab=issue')

    await expect(page.getByRole('heading', { name: 'Issue certificate' })).toBeVisible()
    await page.getByRole('combobox', { name: 'Role' }).click()
    await page.getByRole('option', { name: 'internal-services' }).click()

    await page.getByLabel(/Common name/i).fill(commonName)
    await page.getByRole('button', { name: 'Issue certificate' }).click()

    await expect(page.getByText(/BEGIN CERTIFICATE/).first()).toBeVisible()

    // Switch to Certificates tab, locate the new cert by common name, expand, and revoke it.
    // The search box only renders once the mount has 8+ certificates, so locate the row by
    // text instead of relying on the filter (a fresh OpenBao has just the seeded certs).
    await page.getByRole('tab', { name: /Certificates/i }).click()
    const certRow = page.getByRole('row').filter({ hasText: commonName })
    await expect(certRow.getByRole('button', { name: /^Expand / })).toBeVisible()
    await certRow.getByRole('button', { name: /^Expand / }).click()

    await page.getByRole('button', { name: 'Revoke', exact: true }).click()
    const revokeDialog = page.getByRole('alertdialog')
    await expect(revokeDialog.getByText('Revoke this certificate?')).toBeVisible()
    await revokeDialog.getByRole('button', { name: 'Revoke certificate' }).click()

    await expect(page.getByText('Revoked', { exact: true }).first()).toBeVisible()
    assertNoErrors()
  })

  test('Database: generates dynamic PostgreSQL credentials, renews lease, and revokes lease', async ({
    page,
  }) => {
    const assertNoErrors = trackPageErrors(page)

    await loginWithToken(page)
    await page.goto('/engines/database/database')

    // Roles tab shows seeded PostgreSQL roles
    await expect(page.getByText('app-readonly').first()).toBeVisible()

    // Switch to Credentials tab and mint dynamic credentials
    await page.getByRole('tab', { name: /Credentials/i }).click()
    await page.getByRole('button', { name: 'Generate credentials' }).click()

    // Wait for minted lease row with Renew & Revoke controls
    const renewBtn = page.getByRole('button', { name: /Renew lease for/i }).first()
    await expect(renewBtn).toBeVisible()
    await renewBtn.click()
    await expect(page.getByText(/Renewed/i)).toBeVisible()

    const revokeBtn = page.getByRole('button', { name: /Revoke lease for/i }).first()
    await revokeBtn.click()
    await page
      .getByRole('button', { name: /^Revoke/i })
      .last()
      .click()
    await expect(page.getByText(/Revoked lease/i)).toBeVisible()

    assertNoErrors()
  })
})
