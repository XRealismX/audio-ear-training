import { test, expect } from '@playwright/test';

test('landing through onboarding, diagnostic, training, settings, and reload keeps local state', async ({
  page,
}) => {
  test.setTimeout(240000);
  await page.addInitScript(() => {
    const output = {
      deviceId: 'default',
      kind: 'audiooutput',
      label: 'Sony MDR-7506',
      groupId: 'full-journey-output',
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

  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Adaptive Ear Training/ })).toBeVisible({
    timeout: 20000,
  });
  await page.getByRole('link', { name: /Start Free Assessment/ }).click();
  await page.getByRole('radio', { name: /Sony MDR-7506/ }).check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Apply & Continue' }).click();
  await page.getByRole('spinbutton', { name: 'Measured SPL (dB SPL)' }).fill('81.5');
  await page.getByRole('button', { name: 'Complete Setup' }).click();
  await expect(page.getByRole('heading', { name: "You're Ready!" })).toBeVisible();
  await page.getByRole('button', { name: 'Start Diagnostic Assessment' }).click();

  const resultsHeading = page.getByRole('heading', { name: 'Diagnostic Complete' });
  const nextTrial = page.getByRole('button', { name: 'Next Trial', exact: true });
  const skipIntro = page.getByRole('button', { name: 'Skip — start scored trials' });
  const choices = page.locator('input[data-diagnostic-choice]:not([disabled])');

  await page.getByRole('button', { name: 'Start Assessment' }).click();
  for (let step = 0; step < 1000; step++) {
    if (await resultsHeading.isVisible()) break;

    if (await skipIntro.isVisible()) {
      await skipIntro.click();
      continue;
    }

    if ((await choices.count()) > 0) {
      await choices.first().click();
      if (await nextTrial.isVisible()) {
        await nextTrial.click();
      } else {
        await expect(choices.first().or(skipIntro).or(nextTrial).or(resultsHeading)).toBeVisible({
          timeout: 5000,
        });
      }
      continue;
    }

    if (await nextTrial.isVisible()) {
      await nextTrial.click();
      continue;
    }

    await expect(choices.first().or(skipIntro).or(nextTrial).or(resultsHeading)).toBeVisible({
      timeout: 5000,
    });
  }

  await expect(resultsHeading).toBeVisible({ timeout: 10000 });
  await page.getByRole('button', { name: 'View Dashboard' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Start EQ Trainer' }).first().click();
  await page.getByRole('button', { name: 'Start Session' }).click();
  await page.getByRole('button', { name: 'Choose A', exact: true }).click();
  await expect(page.getByText(/Your response: A · Target: [AB]/)).toBeVisible();
  await expect(page.getByText('Total trials: 1')).toBeVisible();

  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Preferences' }).click();
  await page.getByRole('checkbox', { name: 'Reduced motion' }).check();
  await page.getByRole('checkbox', { name: 'High contrast' }).check();
  await page.getByLabel('Default Session Length').selectOption('30');
  await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-high-contrast', 'true');

  await page.reload();
  await page.getByRole('tab', { name: 'Preferences' }).click();
  await expect(page.getByRole('checkbox', { name: 'Reduced motion' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'High contrast' })).toBeChecked();
  await expect(page.getByLabel('Default Session Length')).toHaveValue('30');

  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  const eqCard = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: 'EQ Trainer', exact: true }),
  });
  await expect(eqCard).toContainText('1 trials');
});
