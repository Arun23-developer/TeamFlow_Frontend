import { test, expect } from '@playwright/test';

test('user can register, create a project and task, and see it appear', async ({ page }) => {
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const email = `e2e.task.${suffix}@teamflow.dev`;
  const projectName = `E2E Project ${suffix}`;
  const uniqueTitle = `E2E Created Task ${suffix}`;

  await page.goto('/register');

  await page.getByLabel('Name').fill('E2E Test User');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Password123!');
  await page.getByLabel('Confirm Password', { exact: true }).fill('Password123!');
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page).toHaveURL(/\/projects/);

  await page.getByRole('button', { name: '+ New Project' }).click();
  await page.getByLabel('Project Name *').fill(projectName);
  await page.getByRole('button', { name: 'Create Project' }).click();

  const projectLink = page.getByRole('link', { name: new RegExp(projectName) });
  await expect(projectLink).toBeVisible();
  await projectLink.click();

  try {
    await page.getByRole('button', { name: '+ New Task' }).click();
    await page.getByRole('textbox', { name: /Title/i }).fill(uniqueTitle);
    await page.getByRole('button', { name: 'Create Task' }).click();

    await expect(page.getByRole('heading', { name: uniqueTitle })).toBeVisible();
  } finally {
    const settingsTab = page.getByRole('tab', { name: 'settings' });
    if (await settingsTab.isVisible().catch(() => false)) {
      await settingsTab.click();
      await page.getByRole('button', { name: 'Delete Project' }).click();
      await page.getByRole('button', { name: 'Confirm Delete' }).click();
      await expect(page).toHaveURL(/\/projects$/);
    }
  }
});
