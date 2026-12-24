import { test, expect, type Page } from '@playwright/test';

const CAL_PROFILE = {
  id: 'dashboard-e2e-profile',
  name: 'Dashboard E2E Headphones',
  deviceId: 'e2e-device',
  compensationCurve: [{ type: 'peaking', frequency: 1000, Q: 1, gain: 0 }],
  splOffsetDb: 0,
  measuredAt: Date.now(),
  confidence: 'manual',
};

const DIAGNOSTIC_RESULT = {
  userId: 'e2e-user',
  completedAt: Date.now(),
  calibrationProfileId: CAL_PROFILE.id,
  thresholds: {
    frequency: { value: 0.25, standardError: 0.1, confidence: 0.8, trials: 10, method: 'quest' },
  },
  recommendedModules: [
    {
      moduleId: 'spatial',
      priority: 2,
      reason: 'Spatial maintenance',
      estimatedSessionsToImprove: 2,
    },
    {
      moduleId: 'eq',
      priority: 1,
      reason: 'Frequency discrimination is your highest-priority diagnostic recommendation.',
      estimatedSessionsToImprove: 4,
    },
  ],
  estimatedSessionTime: 15,
};

async function seedUser(page: Page) {
  await page.addInitScript(
    ([profile, diagnostic]) => {
      localStorage.setItem('calibration-profiles', JSON.stringify([profile]));
      localStorage.setItem('active-calibration-profile', profile.id);
      (window as unknown as { __dashboardE2eDiagnostic: unknown }).__dashboardE2eDiagnostic =
        diagnostic;
    },
    [CAL_PROFILE, DIAGNOSTIC_RESULT] as const
  );
}

async function injectDiagnostic(page: Page) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const patched = await page
      .waitForFunction(
        async () => {
          const databases = await indexedDB.databases();
          if (!databases.some((database) => database.name === 'ear-training-db')) return false;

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

          const diagnostic = (window as unknown as { __dashboardE2eDiagnostic: unknown })
            .__dashboardE2eDiagnostic;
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
      await page.goto('/');
      const shellReady = await page
        .waitForFunction(
          () => {
            return document.querySelector('h1')?.textContent === 'Dashboard';
          },
          undefined,
          { timeout: 30000, polling: 500 }
        )
        .then(() => true)
        .catch(() => false);
      if (shellReady) return;
    } else {
      await page.reload();
    }
  }
  throw new Error('Could not seed diagnostic result into IndexedDB');
}

test('dashboard recommendation leads through a complete persisted training session', async ({
  page,
}) => {
  test.setTimeout(120000);
  await seedUser(page);
  await page.goto('/');
  await injectDiagnostic(page);

  const recommendation = page.getByRole('region', { name: 'Recommended module' });
  await expect(recommendation).toContainText('Frequency discrimination is your highest-priority');
  await expect(page.getByLabel('Total Sessions', { exact: true })).toContainText('0');
  await recommendation.getByRole('link', { name: 'Start EQ Trainer' }).click();

  await expect(page.getByRole('heading', { name: 'EQ Trainer', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start Session' }).click();
  await expect(page.getByRole('button', { name: 'Choose A', exact: true })).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByLabel('Real-time frequency spectrum')).toBeVisible();
  await expect(page.getByLabel('Real-time waveform')).toBeVisible();

  for (let trial = 0; trial < 10; trial++) {
    await page.getByRole('button', { name: 'Choose A', exact: true }).click();
    await expect(page.getByRole('status')).toContainText(/Your response: A · Target: [AB]/);
    await expect(page.getByRole('progressbar', { name: 'Session progress' })).toHaveAttribute(
      'aria-valuenow',
      String(trial + 1)
    );
    await page
      .getByRole('button', {
        name: trial === 9 ? 'Finish Session' : 'Next Trial',
        exact: true,
      })
      .click();
  }

  await expect(page.getByRole('heading', { name: 'Session Complete' })).toBeVisible();
  await expect(page.getByText(/10 trials ·/)).toBeVisible();
  await page.getByRole('button', { name: 'Dashboard', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await expect(page.getByLabel('Total Sessions', { exact: true })).toContainText('1');
  await expect(page.getByLabel('Modules Active', { exact: true })).toContainText('1');

  await page.reload();
  await expect(page.getByLabel('Total Sessions', { exact: true })).toContainText('1', {
    timeout: 30000,
  });

  const persistedSessions = await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const request = indexedDB.open('ear-training-db');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const count: number = await new Promise((resolve, reject) => {
      const request = db.transaction('sessions', 'readonly').objectStore('sessions').count();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return count;
  });
  expect(persistedSessions).toBe(1);
});

test('dashboard maintains comfortable spacing between stats and module Start buttons', async ({
  page,
}) => {
  await seedUser(page);
  await page.goto('/');
  await injectDiagnostic(page);

  const viewports = [
    { name: 'desktop', width: 1280, height: 800 },
    { name: 'mobile', width: 375, height: 812 },
  ] as const;

  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });

    const overview = page.locator('section[aria-label="Training overview"]');
    const recommended = page.locator('section[aria-label="Recommended module"]');
    const overviewBox = await overview.boundingBox();
    const recommendedBox = await recommended.boundingBox();
    expect(overviewBox, `${viewport.name} overview box`).not.toBeNull();
    expect(recommendedBox, `${viewport.name} recommended box`).not.toBeNull();
    expect(
      recommendedBox!.y - (overviewBox!.y + overviewBox!.height),
      `${viewport.name} gap between Training overview and Recommended module`
    ).toBeGreaterThanOrEqual(24);

    const modulesRegion = page.getByRole('region', { name: 'Training modules' });
    const cards = modulesRegion.getByRole('article');
    const cardCount = await cards.count();
    expect(cardCount).toBe(10);

    for (let i = 0; i < cardCount; i++) {
      const card = cards.nth(i);
      const statsRow = card.locator('div', { hasText: /^\d+ trials\d+ day streak$/ }).last();
      const cta = card.getByRole('link', { name: /^(Start|Continue) / });

      const statsBox = await statsRow.boundingBox();
      const ctaBox = await cta.boundingBox();
      expect(statsBox, `${viewport.name} card ${i} stats row box`).not.toBeNull();
      expect(ctaBox, `${viewport.name} card ${i} CTA box`).not.toBeNull();

      const gap = ctaBox!.y - (statsBox!.y + statsBox!.height);
      expect(
        gap,
        `${viewport.name} card ${i} gap between trials/streak row and Start/Continue button`
      ).toBeGreaterThanOrEqual(16);
    }
  }
});
