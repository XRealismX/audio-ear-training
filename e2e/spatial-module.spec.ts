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
    spatial: { value: 0.5, standardError: 0.1, confidence: 0.8, trials: 10, method: 'afc' },
  },
  recommendedModules: [
    { moduleId: 'spatial', priority: 1, reason: 'e2e seed', estimatedSessionsToImprove: 3 },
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
    const patched = await page
      .waitForFunction(
        async () => {
          const databases = await indexedDB.databases();
          if (!databases.some((db) => db.name === 'ear-training-db')) return false;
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
          if (users.length === 0) {
            db.close();
            return false;
          }
          const diagnostic = (window as unknown as { __e2eDiagnostic: unknown }).__e2eDiagnostic;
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
        },
        undefined,
        { timeout: 20000, polling: 400 }
      )
      .then(() => true)
      .catch(() => false);

    if (patched) {
      await page.reload();
      const ready = await page
        .waitForFunction(
          () => {
            const text = document.body.textContent ?? '';
            return text.includes('Dashboard') && text.includes('Spatial Imaging');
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
  throw new Error('Could not seed the Spatial E2E user');
}

/** Shape of a 'modules' store row read directly from IndexedDB in this test. */
interface SpatialProgressRow {
  moduleId: string;
  domain: string;
  totalTrials: number;
  correctTrials: number;
  streakDays: number;
  engineState: { engineType?: string; nAFC?: number };
  thresholdHistory: unknown[];
}

async function readSpatialData(page: Page) {
  return page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const request = indexedDB.open('ear-training-db');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const trials: Array<{
      moduleId: string;
      response: { type: string; interval?: number; params?: Record<string, number> };
    }> = await new Promise((resolve, reject) => {
      const request = db
        .transaction('trials', 'readonly')
        .objectStore('trials')
        .index('by-module')
        .getAll('spatial');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const progress = await new Promise<SpatialProgressRow | undefined>((resolve, reject) => {
      const request = db
        .transaction('modules', 'readonly')
        .objectStore('modules')
        .get('spatial') as IDBRequest<SpatialProgressRow | undefined>;
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return { trials, progress };
  });
}

test.describe('Spatial Imaging module (ticket 09)', () => {
  test.beforeEach(async ({ page }) => {
    await seedCalibratedUser(page);
  });

  test('completes a 3AFC session with spatial meters and persists progress across reload', async ({
    page,
  }) => {
    test.setTimeout(120000);
    await page.goto('/module/spatial');
    await expect(page.getByRole('heading', { name: 'Spatial Imaging' })).toBeVisible({
      timeout: 20000,
    });
    await page.getByRole('button', { name: /3AFC/ }).click();
    await page.getByRole('button', { name: 'Start Session' }).click();

    await expect(page.getByRole('button', { name: 'Play Interval 1' })).toBeVisible({
      timeout: 20000,
    });
    await expect(page.getByRole('button', { name: 'Play Interval 2' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play Interval 3' })).toBeVisible();
    await expect(page.getByRole('meter', { name: 'Phase correlation' })).toBeVisible();
    await expect(page.getByLabel('Stereo phase scope')).toBeVisible();

    for (let trial = 0; trial < 10; trial++) {
      if (trial === 0) {
        await page.getByRole('button', { name: 'Play Interval 1' }).click();
        await expect(page.getByTestId('correlation-indicator')).toBeVisible();
      }
      await page.getByRole('button', { name: 'Choose Interval 1' }).click();
      await expect(page.getByText(/Correct!|Incorrect/)).toBeVisible({ timeout: 10000 });
      await page.getByRole('button', { name: /Next Trial|Finish Session/ }).click();
    }

    await expect(page.getByRole('heading', { name: 'Session Complete' })).toBeVisible();
    await expect(page.getByText(/10 trials ·/)).toBeVisible();
    await expect(page.getByText(/Threshold estimate:/)).toBeVisible();

    const saved = await readSpatialData(page);
    expect(saved.trials).toHaveLength(10);
    expect(saved.trials.every((trial) => trial.response.type === 'forced-choice')).toBe(true);
    expect(saved.trials.every((trial) => trial.response.interval === 1)).toBe(true);
    expect(saved.progress).toMatchObject({
      moduleId: 'spatial',
      domain: 'spatial',
      totalTrials: 10,
      streakDays: 1,
      engineState: { engineType: 'afc', nAFC: 3 },
    });
    expect(saved.progress?.thresholdHistory.length).toBeGreaterThan(0);

    await page.reload();
    const reloaded = await readSpatialData(page);
    expect(reloaded.trials).toHaveLength(10);
    expect(reloaded.progress?.totalTrials).toBe(10);
  });

  test('Adjust & Match previews spatial controls and records their values', async ({ page }) => {
    test.setTimeout(120000);
    await page.goto('/module/spatial');
    await page.getByRole('button', { name: /Adjust & Match/ }).click();
    await page.getByRole('button', { name: 'Start Session' }).click();

    await expect(page.getByRole('slider')).toHaveCount(4, { timeout: 20000 });
    const pan = page.getByRole('slider', { name: 'Pan', exact: true });
    await pan.evaluate((input) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '-0.35');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(pan).toHaveValue('-0.35');

    const preview = page.getByRole('button', { name: 'Play Your Spatial Match' });
    await preview.click();
    await expect(page.getByTestId('correlation-indicator')).toBeVisible();
    await page.getByRole('button', { name: 'Submit Match' }).click();
    await expect(page.getByText(/Correct!|Incorrect/)).toBeVisible({ timeout: 10000 });

    const saved = await readSpatialData(page);
    expect(saved.trials).toHaveLength(1);
    expect(saved.trials[0].response.type).toBe('adjust-match');
    expect(saved.trials[0].response.params).toMatchObject({ pan: -0.35 });
  });
});
