import { expect, test } from '@playwright/test';
import { staff } from './helpers';

test('AOC-4 XBRL: a group company gets a consolidated XBRL document beside the standalone one', async ({ browser }) => {
  const page = await staff(browser);
  const H = { 'X-Requested-With': 'fetch' };
  const get = async (p: string) => (await page.request.get(`/api${p}`, { headers: H })).json();
  const [kaveri] = await get('/clients?q=Kaveri');
  const detail = await get(`/clients/${kaveri.id}`);
  await page.request.patch(`/api/clients/${kaveri.id}`, { headers: H, data: { ...detail.client, flags: { ...detail.client.flags, xbrl: true, consolidated: true } } });
  const xb = (await get(`/obligations?clientId=${kaveri.id}&bucket=all`)).find((o: { form: string }) => o.form === 'AOC-4 XBRL');

  await page.goto(`/filings/${xb.id}/form`);
  await expect(page.getByRole('heading', { name: 'XBRL instance document', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Consolidated XBRL document' }).click();
  await expect(page.getByRole('heading', { name: 'Consolidated XBRL instance document' })).toBeVisible();
  const notes = page.locator('section', { has: page.getByRole('heading', { name: 'Consolidated notes to accounts (XBRL)' }) });
  await expect(notes.getByRole('row', { name: /\[202600\]/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Download XML/ })).toHaveAttribute('href', /doc=consolidated/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/xbrl-consolidated.png` });
  await page.getByRole('tab', { name: 'Standalone XBRL document' }).click();
  await expect(page.getByRole('heading', { name: 'Notes to accounts (XBRL)', exact: true })).toBeVisible();
  await page.request.patch(`/api/clients/${kaveri.id}`, { headers: H, data: { ...detail.client } });
});
