import { expect, test } from '@playwright/test';
import ExcelJS from 'exceljs';
import { staff } from './helpers';

test('Trial balance and XBRL workbook on the AOC-4 XBRL form pack', async ({ browser }) => {
  const page = await staff(browser);
  const H = { 'X-Requested-With': 'fetch' };
  const get = async (p: string) => (await page.request.get(`/api${p}`, { headers: H })).json();
  const [kaveri] = await get('/clients?q=Kaveri');
  const detail = await get(`/clients/${kaveri.id}`);
  await page.request.patch(`/api/clients/${kaveri.id}`, { headers: H, data: { ...detail.client, flags: { ...detail.client.flags, xbrl: true } } });
  const xb = (await get(`/obligations?clientId=${kaveri.id}&bucket=all`)).find((o: { form: string }) => o.form === 'AOC-4 XBRL');

  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('TB');
  for (const r of [['Particulars', 'Debit', 'Credit'], ['Equity Share Capital', null, 500000], ['Profit & Loss A/c', null, 100000], ['Sundry Debtors', 300000, null], ['Cash-in-Hand', 50000, null],
    ['Computers', 250000, null], ['Software Sales', null, 1000000], ['Salaries', 700000, null], ['Mystery', 300000, null]]) ws.addRow(r);
  const buf = Buffer.from(await wb.xlsx.writeBuffer());

  await page.goto(`/filings/${xb.id}/form`);
  const tb = page.locator('section', { has: page.getByRole('heading', { name: 'Trial balance' }) });
  await tb.locator('input[type=file]').setInputFiles({ name: 'TB.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: buf });
  await expect(tb.getByText(/TB.xlsx · 8 ledgers/)).toBeVisible();
  await expect(tb.getByText('1 without a line')).toBeVisible();
  await tb.getByRole('row', { name: /Mystery/ }).locator('select').selectOption('otherExpenses');
  await expect(tb.getByText('Balances', { exact: true })).toBeVisible();
  await expect(tb.getByRole('button', { name: 'Use as the financial statements' })).toBeEnabled();
  if (process.env.SHOTS) await tb.screenshot({ path: `${process.env.SHOTS}/trial-balance.png`, style: '.af-header { visibility: hidden !important; }' });
  await tb.getByRole('button', { name: 'Use as the financial statements' }).click();
  await expect(tb.getByText(/now the filing’s financial statements/)).toBeVisible();

  const notes = page.locator('section', { has: page.getByRole('heading', { name: 'Notes to accounts (XBRL)' }) });
  await notes.getByRole('button', { name: 'Excel workbook' }).click();
  const dialog = page.getByRole('dialog');
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('link', { name: /Download the workbook/ }).click()]);
  expect(download.suggestedFilename()).toMatch(/^AOC-4 XBRL .*\.xlsx$/);
  const path = await download.path();
  const { readFileSync } = await import('node:fs');
  await dialog.locator('input[type=file]').setInputFiles({ name: download.suggestedFilename(), mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: readFileSync(path!) });
  await expect(dialog.getByText(/Workbook uploaded/)).toBeVisible();
  await page.request.patch(`/api/clients/${kaveri.id}`, { headers: H, data: { ...detail.client } });
});
