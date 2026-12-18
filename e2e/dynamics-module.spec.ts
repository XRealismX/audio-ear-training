import { test, expect, type Page } from '@playwright/test';

const CAL_PROFILE = {
  id: 'e2e-profile',
  name: 'E2E Headphones',
  deviceId: 'e2e-device',
  compensationCurve: [{ type: 'peaking', frequency: 1000, Q: 1, gain: 0 }],
  splOffsetDb: 0,
  measuredAt: Date.now(),
  confidence: 'manual',
};

const DIAGNOSTIC_RESULT = {
  userId: 'e2e-user',
  completedAt: Date.now(),
  calibrationProfileId: 'e2e-profile',
  thresholds: {
    dynamics: { value: 0.5, standardError: 0.1, confidence: 0.8, trials: 10, method: 'staircase' },
  },
  recommendedModules: [
    { moduleId: 'dynamics', priority: 1, reason: 'e2e seed', estimatedSessionsToImprove: 3 },
  ],
  estimatedSessionTime: 15,
};

async function seedCalibratedUser(page: Page) {
  await page.addInitScript(
    ([profile, diagnostic]) => {
      localStorage.setItem('calibration-profiles', JSON.stringify([profile]));
      localStorage.setItem('active-calibration-profile', profile.id);
      (window as unknown as { __e2eDiagnostic: unknown }).__e2eDiagnostic = diagnostic;
    },
    [CAL_PROFILE, DIAGNOSTIC_RESULT] as const
  );

  await page.goto('/');
  for (let attempt = 0; attempt < 6; attempt++) {
    const userReady = await page
      .waitForFunction(
        async () => {
          const request = indexedDB.open('ear-training-db');
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
          const read = db.transaction('user', 'readonly').objectStore('user').getAll();
          const users = await new Promise<Record<string, unknown>[]>((resolve, reject) => {
            read.onsuccess = () => resolve(read.result as Record<string, unknown>[]);
            read.onerror = () => reject(read.error);
          });
          db.close();
          return users.length > 0;
        },
        undefined,
        { timeout: 20000, polling: 400 }
      )
      .then(() => true)
      .catch(() => false);
    const patched = userReady
      ? await page
          .evaluate(async (diagnostic) => {
            const request = indexedDB.open('ear-training-db');
            const db = await new Promise<IDBDatabase>((resolve, reject) => {
              request.onsuccess = () => resolve(request.result);
              request.onerror = () => reject(request.error);
            });
            const read = db.transaction('user', 'readonly').objectStore('user').getAll();
            const users = await new Promise<Record<string, unknown>[]>((resolve, reject) => {
              read.onsuccess = () => resolve(read.result as Record<string, unknown>[]);
              read.onerror = () => reject(read.error);
            });
            await new Promise<void>((resolve, reject) => {
              const transaction = db.transaction('user', 'readwrite');
              for (const user of users) {
                user.diagnosticResult = diagnostic;
                transaction.objectStore('user').put(user);
              }
              transaction.oncomplete = () => resolve();
              transaction.onerror = () => reject(transaction.error);
              transaction.onabort = () => reject(transaction.error);
            });
            db.close();
            return true;
          }, DIAGNOSTIC_RESULT)
          .catch(() => false)
      : false;

    if (patched) {
      await page.reload();
      const ready = await page
        .waitForFunction(
          () => {
            const text = document.body.textContent ?? '';
            return text.includes('Dashboard') && text.includes('Dynamics Trainer');
          },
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
  throw new Error('Could not seed the Dynamics E2E user');
}

interface DynamicsProgressRecord {
  moduleId: string;
  domain: string;
  totalTrials: number;
  correctTrials: number;
  streakDays: number;
  engineState: { engineType?: string };
  thresholdHistory: unknown[];
}

async function readDynamicsData(page: Page) {
  return page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const request = indexedDB.open('ear-training-db');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const trials: Array<{
      moduleId: string;
      reactionTime: number;
      response: { type: string; params?: Record<string, number> };
    }> = await new Promise((resolve, reject) => {
      const request = db
        .transaction('trials', 'readonly')
        .objectStore('trials')
        .index('by-module')
        .getAll('dynamics');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const progress = await new Promise<DynamicsProgressRecord | undefined>((resolve, reject) => {
      const request = db.transaction('modules', 'readonly').objectStore('modules').get('dynamics');
      request.onsuccess = () => resolve(request.result as DynamicsProgressRecord | undefined);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return { trials, progress };
  });
}

test.describe('Dynamics trainer module (ticket 08)', () => {
  test.beforeEach(async ({ page }) => {
    await seedCalibratedUser(page);
  });

  test('completes an Adjust & Match session and persists progress across reload', async ({
    page,
  }) => {
    test.setTimeout(120000);
    await page.goto('/module/dynamics');
    await expect(page.getByRole('heading', { name: 'Dynamics Trainer' })).toBeVisible({
      timeout: 20000,
    });
    await page.getByRole('button', { name: /Adjust & Match/ }).click();
    await page.getByRole('button', { name: 'Start Session' }).click();

    await expect(page.getByRole('slider')).toHaveCount(4, { timeout: 20000 });
    const ratio = page.getByRole('slider', { name: 'Ratio', exact: true });
    await ratio.evaluate((input) => {
      const descriptor = Reflect.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
      descriptor?.set?.call(input, '6');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(ratio).toHaveValue('6');

    const playPreview = page.getByRole('button', { name: 'Play Your Dynamics' });
    await playPreview.click();
    await expect(playPreview).toBeEnabled({ timeout: 10000 });

    for (let i = 0; i < 10; i++) {
      await page.getByRole('button', { name: 'Submit Match' }).click();
      await expect(page.getByText(/Correct!|Incorrect/)).toBeVisible({ timeout: 10000 });
      await page.getByRole('button', { name: /Next Trial|Finish Session/ }).click();
    }

    await expect(page.getByRole('heading', { name: 'Session Complete' })).toBeVisible();
    await expect(page.getByText(/10 trials ·/)).toBeVisible();
    await expect(page.getByText(/Threshold estimate:/)).toBeVisible();

    const saved = await readDynamicsData(page);
    expect(saved.trials).toHaveLength(10);
    expect(saved.trials.every((trial) => trial.response.type === 'adjust-match')).toBe(true);
    expect(saved.trials[0].response.params).toMatchObject({ ratio: 6 });
    expect(new Set(saved.trials.map((trial) => trial.reactionTime)).size).toBeGreaterThan(1);
    expect(saved.progress).toMatchObject({
      moduleId: 'dynamics',
      domain: 'dynamics',
      totalTrials: 10,
      streakDays: 1,
      engineState: { engineType: 'staircase' },
    });
    expect(saved.progress?.thresholdHistory.length).toBeGreaterThan(0);

    await page.reload();
    const reloaded = await readDynamicsData(page);
    expect(reloaded.trials).toHaveLength(10);
    expect(reloaded.progress?.totalTrials).toBe(10);
  });

  test('Multiple Choice presents three parameter options and records a response', async ({
    page,
  }) => {
    test.setTimeout(120000);
    await page.goto('/module/dynamics');
    await page.getByRole('button', { name: /Multiple Choice/ }).click();
    await page.getByRole('button', { name: 'Start Session' }).click();

    await expect(page.getByRole('button', { name: 'Play Reference' })).toBeVisible({
      timeout: 20000,
    });
    await expect(page.getByRole('button', { name: 'Play Processed' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Option \d:/ })).toHaveCount(3);
    await page.getByRole('button', { name: /^Option 1:/ }).click();
    await expect(page.getByText(/Correct!|Incorrect/)).toBeVisible({ timeout: 10000 });
    const saved = await readDynamicsData(page);
    expect(saved.trials[0].response.type).toBe('multiple-choice');
  });

  test('2AFC records a forced-choice response', async ({ page }) => {
    test.setTimeout(120000);
    await page.goto('/module/dynamics');
    await page.getByRole('button', { name: /2AFC/ }).click();
    await page.getByRole('button', { name: 'Start Session' }).click();

    await expect(page.getByRole('button', { name: 'Choose Interval 1' })).toBeVisible({
      timeout: 20000,
    });
    await expect(page.getByRole('button', { name: 'Choose Interval 2' })).toBeVisible();
    await page.getByRole('button', { name: 'Choose Interval 1' }).click();
    await expect(page.getByText(/Correct!|Incorrect/)).toBeVisible({ timeout: 10000 });
    const saved = await readDynamicsData(page);
    expect(saved.trials[0].response.type).toBe('forced-choice');
  });
});
