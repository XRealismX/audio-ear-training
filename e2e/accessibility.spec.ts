import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function expectNoWcagAAViolations(page: Page) {
  // Audit the stable UI rather than sampling translucent colors mid-animation.
  await page.waitForTimeout(400);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(results.violations).toEqual([]);
}

test('landing and onboarding have no automated WCAG 2.1 AA violations', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Adaptive Ear Training/ })).toBeVisible({
    timeout: 20000,
  });
  await expectNoWcagAAViolations(page);

  await page.getByRole('link', { name: /Start Free Assessment/ }).click();
  await expect(page.getByRole('heading', { name: 'Select Your Audio Output' })).toBeVisible();
  await expectNoWcagAAViolations(page);
});

test('configured training views have no automated WCAG 2.1 AA violations', async ({ page }) => {
  test.setTimeout(180000);
  await page.addInitScript(() => {
    const output = {
      deviceId: 'default',
      kind: 'audiooutput',
      label: 'Sony MDR-7506',
      groupId: 'a11y-output',
      toJSON() {
        return {
          deviceId: this.deviceId,
          kind: this.kind,
          label: this.label,
          groupId: this.groupId,
        };
      },
    } as MediaDeviceInfo;
    navigator.mediaDevices.enumerateDevices = () => Promise.resolve([output]);
    AudioContext.prototype.setSinkId = () => Promise.resolve();
  });

  await page.goto('/onboarding');
  await page.getByRole('radio', { name: /Sony MDR-7506/ }).check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Apply & Continue' }).click();
  await page.getByRole('spinbutton', { name: 'Measured SPL (dB SPL)' }).fill('81.5');
  await page.getByRole('button', { name: 'Complete Setup' }).click();
  await page.getByRole('button', { name: 'Start Diagnostic Assessment' }).click();
  await expect(page.getByRole('heading', { name: 'Diagnostic Assessment' })).toBeVisible();
  await expectNoWcagAAViolations(page);

  await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const request = indexedDB.open('ear-training-db');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const users: Record<string, unknown>[] = await new Promise((resolve, reject) => {
      const request = db.transaction('user', 'readonly').objectStore('user').getAll();
      request.onsuccess = () => resolve(request.result as Record<string, unknown>[]);
      request.onerror = () => reject(request.error);
    });
    const profileId = localStorage.getItem('active-calibration-profile');
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('user', 'readwrite');
      for (const user of users) {
        user.diagnosticResult = {
          userId: user.id,
          completedAt: Date.now(),
          calibrationProfileId: profileId,
          thresholds: {},
          recommendedModules: [
            {
              moduleId: 'eq',
              priority: 1,
              reason: 'Frequency training recommended for accessibility testing.',
              estimatedSessionsToImprove: 4,
            },
          ],
          estimatedSessionTime: 15,
        };
        transaction.objectStore('user').put(user);
      }
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    db.close();
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible({
    timeout: 20000,
  });
  await expectNoWcagAAViolations(page);

  await page.getByRole('link', { name: 'Start EQ Trainer' }).first().click();
  await expect(page.getByRole('heading', { name: 'EQ Trainer', exact: true })).toBeVisible();
  await expectNoWcagAAViolations(page);
  await page.getByRole('button', { name: 'Start Session' }).click();
  await expect(page.getByRole('button', { name: 'Choose A', exact: true })).toBeVisible();
  await expectNoWcagAAViolations(page);

  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  for (const tab of ['Audio', 'Calibration', 'Data', 'Preferences']) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await expect(page.getByRole('tabpanel', { name: tab, exact: true })).toBeVisible();
    await expectNoWcagAAViolations(page);
  }

  await page.getByRole('tab', { name: 'Calibration', exact: true }).click();
  await page.getByRole('button', { name: 'Add Profile' }).click();
  await expect(page.getByRole('dialog', { name: 'Add Calibration Profile' })).toBeVisible();
  await expectNoWcagAAViolations(page);
  await page.keyboard.press('Escape');

  await page.getByRole('tab', { name: 'Preferences', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Reduced motion' }).check();
  await page.getByRole('checkbox', { name: 'High contrast' }).check();
  await expectNoWcagAAViolations(page);
  const transitionDuration = await page
    .locator('.skip-link')
    .evaluate((element) => getComputedStyle(element).transitionDuration);
  expect(transitionDuration).toMatch(/^(?:0\.01ms|1e-05s)$/);
});

test('offline page respects reduced motion and has no automated WCAG 2.1 AA violations', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce', contrast: 'more' });
  await page.goto('/offline');
  await expect(page.getByRole('heading', { name: 'Offline training' })).toBeVisible({
    timeout: 20000,
  });
  await expectNoWcagAAViolations(page);

  const animationDuration = await page
    .locator('.skip-link')
    .evaluate((element) => getComputedStyle(element).transitionDuration);
  expect(animationDuration).toMatch(/^(?:0\.01ms|1e-05s)$/);
});
