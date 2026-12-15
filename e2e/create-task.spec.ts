import { test, expect } from '@playwright/test';

test('user can log in, open a project, create a task, and see it appear', async ({ page }) => {
  await page.goto('/login');

  await page.getByRole('textbox', { name: 'Email' }).fill('alice@teamflow.dev');
  await page.getByLabel('Password', { exact: true }).filter({ visible: true }).fill('Password123!');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/projects/);
  await page.getByRole('link', { name: /TeamFlow Web Platform/i }).click();

  const uniqueTitle = `E2E Created Task ${Date.now()}`;
  await page.getByRole('button', { name: '+ New Task' }).click();
  await page.getByRole('textbox', { name: /Title/i }).fill(uniqueTitle);
  await page.getByRole('button', { name: 'Create Task' }).click();

  await expect(page.getByRole('heading', { name: uniqueTitle })).toBeVisible();
});
