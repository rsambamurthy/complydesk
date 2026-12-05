import { expect, test } from '@playwright/test';
import { staff } from './helpers';

test('the Integrata frame, dashboard and calendar', async ({ browser }) => {
  const page = await staff(browser);
  await expect(page.locator('.af-header')).toContainText('ComplyDesk');
  await expect(page.locator('html')).toHaveAttribute('data-product', 'complydesk');
  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Lakshmi/ })).toBeVisible();
  await page.getByRole('link', { name: 'Compliance calendar' }).click();
  await expect(page.getByRole('heading', { name: 'Compliance calendar' })).toBeVisible();
  // Administration sits last, before Help, with its pages as sidebar items.
  await page.getByRole('button', { name: 'Administration' }).click();
  for (const name of ['Settings', 'Plan & payment', 'Compliance rules', 'Users', 'Integrations', 'Audit log']) await expect(page.getByRole('link', { name })).toBeVisible();
});

test('a filing moves through the workflow from the calendar', async ({ browser }) => {
  const page = await staff(browser, 'karthik@demo.in');
  await page.goto('/clients');
  await page.getByText('Kaveri Software Private Limited').first().click();
  await page.locator('table tbody tr', { hasText: 'MSME-1' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Start collecting data' }).click();
  await expect(dialog.locator('.badge, .stage, span').filter({ hasText: 'Collecting data' }).first()).toBeVisible();
});
