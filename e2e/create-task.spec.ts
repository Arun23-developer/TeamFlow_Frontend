import { test, expect } from '@playwright/test';

test('user can log in, open a project, create a task, and see it appear', async ({ page }) => {
  await page.goto('http://localhost:3000/login');

  await page.getByLabel('Email').fill('alice@teamflow.dev');
  await page.getByLabel('Password').fill('Password123!');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/projects/);
  await page.getByText('TeamFlow Web Platform').click();

  await page.getByRole('button', { name: '+ New Task' }).click();
  await page.getByLabel('Title *').fill('E2E Created Task');
  await page.getByRole('button', { name: 'Create Task' }).click();

  await expect(page.getByText('E2E Created Task').first()).toBeVisible();
});
