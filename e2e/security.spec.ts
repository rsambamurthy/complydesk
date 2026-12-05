import { expect, test } from '@playwright/test';
import { generateSync } from 'otplib';
import { signIn, staff } from './helpers';

test('two-factor: set up in My account, then sign-in asks for the code', async ({ browser }) => {
  const page = await staff(browser, 'karthik@demo.in');
  await page.locator('.af-user-chip').click();
  await expect(page.getByRole('heading', { name: 'My account' })).toBeVisible();
  await page.getByRole('button', { name: /Set up two-factor/ }).click();
  const secret = (await page.locator('.mfa-setup code').innerText()).replace(/\s/g, '');
  await page.locator('.mfa-setup .otp-input').fill(generateSync({ secret }));
  await page.locator('.mfa-setup').getByRole('button').click();
  await expect(page.locator('.recovery-codes span')).toHaveCount(10);

  const fresh = await (await browser.newContext()).newPage();
  await signIn(fresh, 'karthik@demo.in');
  await expect(fresh.getByRole('heading', { name: 'Two-factor authentication' })).toBeVisible();
  await fresh.locator('.otp-input').fill(generateSync({ secret }));
  await fresh.getByRole('button', { name: 'Continue' }).click();
  await expect(fresh).toHaveURL(/\/dashboard/);
});

test('integrations: an API key is shown once and works on /api/v1', async ({ browser, request }) => {
  const page = await staff(browser);
  await page.goto('/admin/integrations');
  await page.getByRole('button', { name: 'Create key' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('E2E');
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  const key = (await page.getByRole('dialog').locator('p.mono').innerText()).trim();
  expect(key).toMatch(/^cd_/);
  const r = await request.get('/api/v1/clients', { headers: { Authorization: `Bearer ${key}` } });
  expect(r.ok()).toBeTruthy();
  expect((await r.json()).total).toBe(4);
  await page.getByRole('button', { name: 'I’ve saved it' }).click();
  await expect(page.locator('table tbody tr', { hasText: 'E2E' })).toContainText('Active');
});
