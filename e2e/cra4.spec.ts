import { expect, test } from '@playwright/test';
import { staff } from './helpers';

test('CRA-4: the cost audit report XBRL on the form pack, cost auditor from the records', async ({ browser }) => {
  const page = await staff(browser);
  const H = { 'X-Requested-With': 'fetch' };
  const get = async (p: string) => (await page.request.get(`/api${p}`, { headers: H })).json();
  const [kaveri] = await get('/clients?q=Kaveri');
  const detail = await get(`/clients/${kaveri.id}`);
  await page.request.patch(`/api/clients/${kaveri.id}`, { headers: H, data: { ...detail.client, flags: { ...detail.client.flags, costRecords: true, costAudit: true } } });
  const cra4 = (await get(`/obligations?clientId=${kaveri.id}&bucket=all`)).find((o: { form: string }) => o.form === 'CRA-4');
  await page.request.put(`/api/obligations/${cra4.id}/form`, { headers: H, data: { values: { 'cost.firmName': 'Iyer & Associates', 'cost.membership': '45678', 'cost.partner': 'Ravi Iyer', craQualified: 'No' } } });

  await page.goto(`/filings/${cra4.id}/form`);
  await expect(page.getByRole('heading', { name: 'XBRL instance document' })).toBeVisible();
  await expect(page.getByText(/facts · Costing Taxonomy 2019/)).toBeVisible();
  const notes = page.locator('section', { has: page.getByRole('heading', { name: 'Cost audit report (XBRL)' }) });
  await expect(notes.getByRole('row', { name: /\[100320\]/ })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/cra4-form-pack.png` });
  await notes.getByRole('row', { name: /\[100300\] Cost auditor(?!’s)/ }).click();
  await expect(page.getByRole('dialog').getByText('Iyer & Associates').or(page.getByRole('dialog').locator('input[value="Iyer & Associates"]'))).toBeVisible();
  await page.request.patch(`/api/clients/${kaveri.id}`, { headers: H, data: { ...detail.client } });
});
