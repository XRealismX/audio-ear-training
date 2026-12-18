import { test, expect, type Page } from '@playwright/test';

/**
 * E2E for ticket 07 (EQ trainer): seed a calibrated user with a completed
 * diagnostic, open /module/eq, run a short A/B session, and verify trials
 * are persisted to IndexedDB.
 */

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
    frequency: { value: 0.5, standardError: 0.1, confidence: 0.8, trials: 10, method: 'quest' },
  },
  recommendedModules: [
    { moduleId: 'eq', priority: 1, reason: 'e2e seed', estimatedSessionsToImprove: 3 },
  ],
  estimatedSessionTime: 15,
};

async function seedUser(page: Page) {
  await page.addInitScript(
    ([profile, diag]) => {
      localStorage.setItem('calibration-profiles', JSON.stringify([profile]));
      localStorage.setItem('active-calibration-profile', profile.id);
      // Stash the diagnostic so we can inject it into IndexedDB once the app creates the user record
      (window as unknown as { __e2eDiagnostic: unknown }).__e2eDiagnostic = diag;
    },
    [CAL_PROFILE, DIAGNOSTIC_RESULT] as const,
  );
}

/** Shape of a 'modules' store row read directly from IndexedDB in this test. */
interface EqProgressRow {
  moduleId: string;
  domain: string;
  totalTrials: number;
  correctTrials: number;
  engineState: object;
  thresholdHistory: unknown[];
}

/** Seed a calibrated, diagnosed user; retry until the app shell (Dashboard) renders. */
async function injectDiagnostic(page: Page) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const patched = await page
      .waitForFunction(patchFn, undefined, { timeout: 20000, polling: 400 })
      .then(() => true)
      .catch(() => false);
    if (patched) {
      await page.reload();
      // Boot is slow on a network drive (worklet + WASM init) — poll instead of
      // a fixed wait, and only accept the app shell, not the Diagnostic gate
      const shellReady = await page
        .waitForFunction(
          () => {
            const t = document.body.textContent ?? '';
            return t.includes('Dashboard') && t.includes('EQ Trainer');
          },
          undefined,
          { timeout: 30000, polling: 500 },
        )
        .then(() => true)
        .catch(() => false);
      if (shellReady) return;
    }
    // App not ready yet — reload to retry from a clean navigation
    await page.reload();
    await page.waitForTimeout(1500);
  }
  throw new Error('Could not seed diagnostic result into IndexedDB');
}

// Runs inside the page via waitForFunction: attach the diagnostic result to
// every user record in IndexedDB. Returns false if the app hasn't created one yet.
async function patchFn(): Promise<boolean> {
  const dbs = await indexedDB.databases();
  if (!dbs.some(d => d.name === 'ear-training-db' && (d.version ?? 0) >= 1)) return false;
  const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('ear-training-db');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const db = await open();
  const users: Record<string, unknown>[] = await new Promise((resolve, reject) => {
    const tx = db.transaction('user', 'readonly');
    const r = tx.objectStore('user').getAll();
    r.onsuccess = () => resolve(r.result as Record<string, unknown>[]);
    r.onerror = () => reject(r.error);
  });
  if (users.length === 0) {
    db.close();
    return false;
  }
  const diag = (window as unknown as { __e2eDiagnostic: unknown }).__e2eDiagnostic;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('user', 'readwrite');
    for (const u of users) {
      u.diagnosticResult = diag;
      tx.objectStore('user').put(u);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  db.close();
  return true;
}

async function trialCount(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const req = indexedDB.open('ear-training-db');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction('trials', 'readonly');
    const count: number = await new Promise((resolve, reject) => {
      const r = tx.objectStore('trials').count();
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    db.close();
    return count;
  });
}

test.describe('EQ trainer module (ticket 07)', () => {
  test.beforeEach(async ({ page }) => {
    await seedUser(page);
    await page.goto('/');
    await injectDiagnostic(page);
  });

  test('module page loads with setup controls and starts a session', async ({ page }) => {
    await page.goto('/module/eq');
    await expect(page.getByRole('heading', { name: 'EQ Trainer' })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('Starting Difficulty')).toBeVisible();
    await expect(page.getByRole('button', { name: /A\/B Comparison/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start Session' })).toBeVisible();

    await page.getByRole('button', { name: 'Start Session' }).click();
    await expect(page.getByText(/Listen and identify/)).toBeVisible();
    // A/B mode renders two interval buttons with Play controls
    await expect(page.getByRole('button', { name: 'Choose A' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Choose B' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Play/ }).first()).toBeVisible();
  });

  test('answering A/B completes 10 trials and persists trials and module progress', async ({ page }) => {
    test.setTimeout(120000);
    await page.goto('/module/eq');
    await page.getByRole('button', { name: 'Start Session' }).click();
    await expect(page.getByRole('button', { name: 'Choose A' })).toBeVisible({ timeout: 20000 });

    const before = await trialCount(page);

    for (let i = 0; i < 10; i++) {
      await page.getByRole('button', { name: 'Choose A' }).click();
      await expect(page.getByText(/Correct!|Incorrect/)).toBeVisible({ timeout: 10000 });
      await page.getByRole('button', { name: /Next Trial|Finish Session/ }).click();
    }

    await expect(page.getByRole('heading', { name: 'Session Complete' })).toBeVisible();
    await expect(page.getByText(/10 trials ·/)).toBeVisible();
    await expect(page.getByText(/Threshold estimate:/)).toBeVisible();

    const after = await trialCount(page);
    expect(after - before).toBe(10);

    const progress = await page.evaluate(async () => {
      const db: IDBDatabase = await new Promise((resolve, reject) => {
        const req = indexedDB.open('ear-training-db');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const value = await new Promise<EqProgressRow | undefined>((resolve, reject) => {
        const req = db
          .transaction('modules', 'readonly')
          .objectStore('modules')
          .get('eq') as IDBRequest<EqProgressRow | undefined>;
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return value;
    });
    expect(progress).toMatchObject({ moduleId: 'eq', domain: 'frequency', totalTrials: 10 });
    if (!progress) throw new Error('EQ module progress was not persisted');
    expect(progress.correctTrials).toBeGreaterThanOrEqual(0);
    expect(progress.correctTrials).toBeLessThanOrEqual(10);
    expect(progress.engineState).toBeDefined();
    expect(progress.thresholdHistory.length).toBeGreaterThan(0);
  });

  test('2AFC mode renders two intervals and validates forced-choice responses', async ({ page }) => {
    await page.goto('/module/eq');
    await page.getByRole('button', { name: /2AFC/ }).click();
    await page.getByRole('button', { name: 'Start Session' }).click();
    await expect(page.getByRole('button', { name: /Interval 1/ })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole('button', { name: /Interval 2/ })).toBeVisible();

    await page.getByRole('button', { name: /Interval 1/ }).click();
    await expect(page.getByText(/Correct!|Incorrect/)).toBeVisible({ timeout: 10000 });
  });

  test('Adjust & Match renders three bands and plays the user EQ settings', async ({ page }) => {
    test.setTimeout(120000);
    await page.addInitScript(() => {
      const playedRms: number[] = [];
      (window as unknown as { __playedRms: number[] }).__playedRms = playedRms;
      // Capture the native start() before patching; the wrapper delegates via
      // .apply(this, args) so the original runs with the caller's node as `this`.
      // eslint-disable-next-line @typescript-eslint/unbound-method -- method reference is required for delegation
      const originalStart = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        const samples = this.buffer?.getChannelData(0);
        if (samples) {
          let sumSquares = 0;
          let count = 0;
          for (let i = 0; i < samples.length; i += 16) {
            sumSquares += samples[i] * samples[i];
            count++;
          }
          playedRms.push(Math.sqrt(sumSquares / Math.max(1, count)));
        }
        return originalStart.apply(this, args);
      };
    });

    await page.goto('/module/eq');
    await page.getByRole('button', { name: /Adjust & Match/ }).click();
    await page.getByRole('button', { name: 'Start Session' }).click();

    await expect(page.getByRole('heading', { name: 'Band 1', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Band 2', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Band 3', exact: true })).toBeVisible();
    await expect(page.getByRole('slider')).toHaveCount(9);

    const playUserEQ = page.getByRole('button', { name: 'Play Your EQ' });
    await playUserEQ.click();
    await page.waitForFunction(() => (window as unknown as { __playedRms: number[] }).__playedRms.length === 1);
    await expect(playUserEQ).toBeEnabled({ timeout: 5000 });

    const band2Gain = page.getByRole('slider', { name: 'Band 2 Gain' });
    await band2Gain.evaluate(input => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '6');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(band2Gain).toHaveValue('6');
    await playUserEQ.click();
    await page.waitForFunction(() => (window as unknown as { __playedRms: number[] }).__playedRms.length === 2);

    const playedRms = await page.evaluate(() => (window as unknown as { __playedRms: number[] }).__playedRms);
    expect(playedRms[1]).toBeGreaterThan(playedRms[0]);

    await page.getByRole('button', { name: 'Submit Match' }).click();
    await expect(page.getByText(/Correct!|Incorrect/)).toBeVisible({ timeout: 10000 });
  });

  test('unknown module shows the not-found screen', async ({ page }) => {
    await page.goto('/module/does-not-exist');
    await expect(page.getByRole('heading', { name: 'Module Not Found' })).toBeVisible({ timeout: 20000 });
  });
});
