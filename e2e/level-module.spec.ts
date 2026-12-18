import { test, expect, type Page } from '@playwright/test';
import type { DiagnosticResult } from '@/audio/types';

const CAL_PROFILE = {
  id: 'e2e-profile',
  name: 'E2E Headphones',
  deviceId: 'e2e-device',
  compensationCurve: [{ type: 'peaking', frequency: 1000, Q: 1, gain: 0 }],
  splOffsetDb: 0,
  measuredAt: Date.now(),
  confidence: 'manual',
};

const DIAGNOSTIC_RESULT: DiagnosticResult = {
  userId: 'e2e-user',
  completedAt: Date.now(),
  calibrationProfileId: 'e2e-profile',
  thresholds: {
    level: { value: 0.5, standardError: 0.1, confidence: 0.8, trials: 10, method: 'staircase' },
  },
  recommendedModules: [
    { moduleId: 'level', priority: 1, reason: 'e2e seed', estimatedSessionsToImprove: 3 },
  ],
  estimatedSessionTime: 15,
};

async function seedCalibratedUser(page: Page) {
  await page.addInitScript(
    ([profile, diagnostic]) => {
      localStorage.setItem('calibration-profiles', JSON.stringify([profile]));
      localStorage.setItem('active-calibration-profile', profile.id);
      (window as unknown as { __e2eDiagnostic: DiagnosticResult }).__e2eDiagnostic = diagnostic;
    },
    [CAL_PROFILE, DIAGNOSTIC_RESULT] as const
  );

  await page.goto('/');
  for (let attempt = 0; attempt < 6; attempt++) {
    const patched = await page
      .waitForFunction(
        async () => {
          const { repositories } = await import('/src/storage/db.ts');
          const user = await repositories.user.get();
          if (!user) return false;
          const diagnostic = (window as unknown as { __e2eDiagnostic: DiagnosticResult })
            .__e2eDiagnostic;
          await repositories.user.put({ ...user, diagnosticResult: diagnostic });
          return true;
        },
        undefined,
        { timeout: 20000, polling: 400 }
      )
      .then(() => true)
      .catch(() => false);

    if (patched) {
      await page.goto('/');
      const ready = await page
        .waitForFunction(
          () => document.querySelector('h1')?.textContent === 'Dashboard',
          undefined,
          { timeout: 30000, polling: 500 }
        )
        .then(() => true)
        .catch(() => false);
      if (ready) return;
    }
    await page.reload();
    await page.waitForTimeout(1500);
  }
  throw new Error('Could not seed the Level E2E user');
}

async function readLevelData(page: Page) {
  return page.evaluate(async () => {
    // Exercise the same public repository contract used by the application,
    // rather than coupling this browser test to IndexedDB schema details.
    const { repositories } = await import('/src/storage/db.ts');
    const [trials, progress] = await Promise.all([
      repositories.trials.getByModule('level'),
      repositories.moduleProgress.get('level'),
    ]);
    return { trials, progress };
  });
}

test.describe('Level & Loudness module (ticket 10)', () => {
  test.beforeEach(async ({ page }) => {
    await seedCalibratedUser(page);
  });

  test('completes a 2AFC session with loudness meters and persists progress across reload', async ({
    page,
  }) => {
    test.setTimeout(120000);
    await page.goto('/module/level');
    await expect(page.getByRole('heading', { name: 'Level & Loudness' })).toBeVisible({
      timeout: 20000,
    });
    await page.getByRole('button', { name: /2AFC/ }).click();
    await page.getByRole('button', { name: 'Start Session' }).click();

    await expect(page.getByRole('button', { name: 'Choose Interval 1' })).toBeVisible({
      timeout: 20000,
    });
    await expect(page.getByRole('button', { name: 'Choose Interval 2' })).toBeVisible();
    await expect(page.getByRole('meter', { name: 'LUFS meter' })).toBeVisible();
    await expect(page.getByRole('meter', { name: 'True peak meter' })).toBeVisible();
    await expect(page.getByLabel('K-system scale')).toBeVisible();

    for (let trial = 0; trial < 10; trial++) {
      if (trial === 0) {
        await page.getByRole('button', { name: 'Play A', exact: true }).click();
        await expect(page.getByTestId('lufs-value')).not.toHaveText('-∞ LUFS');
      }
      await page.getByRole('button', { name: 'Choose Interval 1' }).click();
      await expect(page.getByText(/Correct!|Incorrect/)).toBeVisible({ timeout: 10000 });
      await page.getByRole('button', { name: /Next Trial|Finish Session/ }).click();
    }

    await expect(page.getByRole('heading', { name: 'Session Complete' })).toBeVisible();
    await expect(page.getByText(/10 trials ·/)).toBeVisible();
    await expect(page.getByText(/Threshold estimate:/)).toBeVisible();

    const saved = await readLevelData(page);
    expect(saved.trials).toHaveLength(10);
    expect(
      saved.trials.every(
        (trial) => trial.response.type === 'forced-choice' && trial.response.interval === 1
      )
    ).toBe(true);
    expect(saved.progress).toMatchObject({
      moduleId: 'level',
      domain: 'level',
      totalTrials: 10,
      streakDays: 1,
    });
    expect(saved.progress?.thresholdHistory.length).toBeGreaterThan(0);

    await page.reload();
    await expect(page.getByText('Total trials: 10')).toBeVisible({ timeout: 20000 });
    const reloaded = await readLevelData(page);
    expect(reloaded.trials).toHaveLength(10);
    expect(reloaded.progress?.totalTrials).toBe(10);
  });

  test('Adjust & Match previews the level control and records its value', async ({ page }) => {
    test.setTimeout(120000);
    await page.goto('/module/level');
    await page.getByRole('button', { name: /Adjust & Match/ }).click();
    await page.getByRole('button', { name: 'Start Session' }).click();

    const control = page.getByRole('slider');
    await expect(control).toHaveCount(1, { timeout: 20000 });
    const label = await control.getAttribute('aria-label');
    const setting =
      label === 'Gain'
        ? { value: '1.5', key: 'gainDb' }
        : label === 'True Peak'
          ? { value: '-1.2', key: 'truePeak' }
          : { value: '14.2', key: 'crestFactor' };
    await control.evaluate((input, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, setting.value);
    await expect(control).toHaveValue(setting.value);

    await page.getByRole('button', { name: 'Play Your Level Match' }).click();
    await expect(page.getByTestId('lufs-value')).not.toHaveText('-∞ LUFS');
    await page.getByRole('button', { name: 'Submit Match' }).click();
    await expect(page.getByText(/Correct!|Incorrect/)).toBeVisible({ timeout: 10000 });

    const saved = await readLevelData(page);
    expect(saved.trials).toHaveLength(1);
    const response = saved.trials[0].response;
    expect(response.type).toBe('adjust-match');
    if (response.type !== 'adjust-match') {
      throw new Error('Expected an adjust-match response');
    }
    expect(response.params).toMatchObject({ [setting.key]: Number(setting.value) });
  });
});
