import { test, expect } from '@playwright/test';

test('all MVP exercise generators stay below 50ms per exercise', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Adaptive Ear Training/ })).toBeVisible({
    timeout: 20000,
  });

  const measurements = await page.evaluate(async () => {
    const { getModule } = await import('/src/modules/registry.ts');
    return (['eq', 'dynamics', 'spatial', 'level'] as const).map((moduleId) => {
      const trainingModule = getModule(moduleId);
      if (!trainingModule) throw new Error(`Missing module ${moduleId}`);
      const iterations = 100;
      const startedAt = performance.now();
      for (let index = 0; index < iterations; index++) {
        trainingModule.generateExercise({ level: 0.1 + (index % 80) / 100 }, index + 42);
      }
      return { moduleId, averageMilliseconds: (performance.now() - startedAt) / iterations };
    });
  });

  for (const measurement of measurements) {
    expect(
      measurement.averageMilliseconds,
      `${measurement.moduleId} average generation time`
    ).toBeLessThan(50);
  }
});

test('training UI remains responsive during audio playback', async ({ page }) => {
  await page.addInitScript(() => {
    const profile = {
      id: 'performance-profile',
      name: 'Performance Headphones',
      deviceId: 'default',
      compensationCurve: [],
      splOffsetDb: 0,
      measuredAt: Date.now(),
      confidence: 'manual',
    };
    localStorage.setItem('calibration-profiles', JSON.stringify([profile]));
    localStorage.setItem('active-calibration-profile', profile.id);
  });

  await page.goto('/diagnostic');
  await expect(page.getByRole('heading', { name: 'Diagnostic Assessment' })).toBeVisible({
    timeout: 20000,
  });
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
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('user', 'readwrite');
      for (const user of users) {
        user.diagnosticResult = {
          userId: user.id,
          completedAt: Date.now(),
          calibrationProfileId: 'performance-profile',
          thresholds: {},
          recommendedModules: [],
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
  await page.reload();
  await page.goto('/module/eq');
  await page.getByRole('button', { name: 'Start Session' }).click();
  await page.getByRole('button', { name: 'Play A', exact: true }).click();

  const frameTimes = await page.evaluate(async () => {
    const samples: number[] = [];
    let previous = performance.now();
    await new Promise<void>((resolve) => {
      const sample = (now: number) => {
        samples.push(now - previous);
        previous = now;
        if (samples.length >= 60) resolve();
        else requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    return samples;
  });
  const average = frameTimes.reduce((sum, duration) => sum + duration, 0) / frameTimes.length;
  const p95 = [...frameTimes].sort((a, b) => a - b)[Math.floor(frameTimes.length * 0.95)];
  expect(average).toBeLessThan(18.5);
  expect(p95).toBeLessThan(25);
});

test('AudioWorklet and WASM initialize within the one-second local budget', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Adaptive Ear Training/ })).toBeVisible({
    timeout: 20000,
  });

  await page.getByRole('link', { name: /Start Free Assessment/ }).click();
  await expect(page.getByRole('heading', { name: 'Select Your Audio Output' })).toBeVisible({
    timeout: 20000,
  });
  await page.waitForFunction(
    () => performance.getEntriesByName('audio-worklet-wasm-ready').length > 0
  );
  const loadMilliseconds = await page.evaluate(
    () => performance.getEntriesByName('audio-worklet-wasm-ready').at(-1)?.duration
  );
  expect(loadMilliseconds).toBeDefined();
  expect(loadMilliseconds!).toBeLessThan(1000);
});
