import { expect, test } from '@playwright/test';
import { staff } from './helpers';

test('AOC-4 XBRL notes: filled from the records, edited and saved on the form pack', async ({ browser }) => {
  const page = await staff(browser);
  const H = { 'X-Requested-With': 'fetch' };
  const get = async (p: string) => (await page.request.get(`/api${p}`, { headers: H })).json();
  // Kaveri files AOC-4 XBRL.
  const [kaveri] = await get('/clients?q=Kaveri');
  const detail = await get(`/clients/${kaveri.id}`);
  await page.request.patch(`/api/clients/${kaveri.id}`, { headers: H, data: { ...detail.client, flags: { ...detail.client.flags, xbrl: true } } });
  const xb = (await get(`/obligations?clientId=${kaveri.id}&bucket=all`)).find((o: { form: string }) => o.form === 'AOC-4 XBRL');

  await page.goto(`/filings/${xb.id}/form`);
  const notes = page.locator('section', { has: page.getByRole('heading', { name: 'Notes to accounts (XBRL)' }) });
  await expect(notes).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/notes-list.png`, fullPage: true });

  // Share capital comes from the register of members.
  await notes.getByRole('row', { name: /\[200100\]/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Classes of share capital' }).or(dialog.getByText('Classes of share capital').first())).toBeVisible();
  await dialog.getByRole('link', { name: /Equity shares 1/ }).first().click();
  await expect(dialog.locator('input[title^="From the client"]').first()).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/notes-share-capital.png`, fullPage: true });
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();

  // The accounting policies note: typed and saved.
  await notes.getByRole('row', { name: /\[200800\]/ }).click();
  await dialog.locator('textarea').first().fill('Prepared under the historical cost convention on the accrual basis.');
  await dialog.getByRole('button', { name: 'Save note' }).click();
  await expect(dialog.getByRole('button', { name: 'Save note' })).toBeDisabled();
  await expect(dialog.locator('textarea').first()).toHaveValue(/historical cost/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/notes-policies.png`, fullPage: true });
});
