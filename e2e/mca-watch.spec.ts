import { expect, test } from '@playwright/test';
import { staff } from './helpers';

test('MCA Watch: add a document, read it, turn a proposal into a draft update', async ({ browser }) => {
  const page = await staff(browser, 'admin@demo.in');
  await page.getByRole('button', { name: 'Integrata platform' }).click();
  await page.getByRole('link', { name: 'MCA Watch' }).click();
  await expect(page.getByRole('heading', { name: 'MCA Watch' })).toBeVisible();

  await page.getByRole('button', { name: 'Add a document' }).click();
  const add = page.getByRole('dialog');
  await add.getByLabel('Title').fill('Companies (Accounts) Amendment Rules, 2026 — revised AOC-4 XBRL business rules');
  await add.getByLabel(/^Text/).fill('MCA notifies revised business rules for companies filing AOC-4 XBRL, effective 2026-04-01.');
  await add.getByRole('button', { name: 'Add', exact: true }).click();

  const item = page.getByRole('dialog');
  await item.getByRole('button', { name: 'Read with AI' }).click();
  await expect(item.getByRole('heading', { name: 'Proposals' })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/watch-item.png` });
  await item.getByRole('button', { name: 'Create draft update' }).click();
  await expect(item.getByRole('link', { name: 'publish it under Regulatory updates' })).toBeVisible();
  await item.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(page.getByRole('row', { name: /Amendment Rules, 2026/ })).toContainText('1 of 2 open');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/watch-list.png` });
});
