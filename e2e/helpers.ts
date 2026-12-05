import { expect, type Browser, type Page } from '@playwright/test';

/** Sign in to the demo workspace (seeded password) and land on the dashboard. */
export async function signIn(page: Page, email = 'admin@demo.in', password = 'Demo@12345') {
  await page.goto('/login');
  await page.getByLabel('Workspace').fill('demo');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
export async function staff(browser: Browser, email = 'admin@demo.in') {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email);
  await expect(page).toHaveURL(/\/dashboard/);
  return page;
}
