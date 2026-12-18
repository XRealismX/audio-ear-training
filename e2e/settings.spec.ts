import { test, expect } from '@playwright/test';

const CALIBRATION_PROFILE = {
  id: 'settings-e2e-profile',
  name: 'Settings E2E Headphones',
  deviceId: 'settings-e2e-device',
  headphoneModel: 'Sennheiser HD 600',
  compensationCurve: [],
  splOffsetDb: 0,
  measuredAt: 1,
  confidence: 'auto',
};

test('output device persists and follows the active calibration profile', async ({ page }) => {
  await page.addInitScript((baseProfile) => {
    const profiles = [
      { ...baseProfile, id: 'default-profile', name: 'Default Profile', deviceId: 'default' },
      {
        ...baseProfile,
        id: 'headphones-profile',
        name: 'Headphones Profile',
        deviceId: 'headphones',
      },
      {
        ...baseProfile,
        id: 'studio-profile',
        name: 'Studio Profile',
        deviceId: 'default',
      },
    ];
    localStorage.setItem('calibration-profiles', JSON.stringify(profiles));
    localStorage.setItem('active-calibration-profile', 'default-profile');
    localStorage.setItem(
      'onboarding-draft',
      JSON.stringify({ step: 'complete', deviceId: 'default' })
    );

    const outputs = [
      { deviceId: 'default', label: 'Default Device' },
      { deviceId: 'headphones', label: 'Studio Headphones' },
    ].map(
      (output) =>
        ({
          ...output,
          kind: 'audiooutput',
          groupId: 'settings-device-group',
          toJSON() {
            return {
              deviceId: this.deviceId,
              kind: this.kind,
              label: this.label,
              groupId: this.groupId,
            };
          },
        }) as MediaDeviceInfo
    );
    navigator.mediaDevices.enumerateDevices = () => Promise.resolve(outputs);
    const sinkIds: string[] = [];
    (window as unknown as { __settingsSinkIds: string[] }).__settingsSinkIds = sinkIds;
    AudioContext.prototype.setSinkId = (deviceId: string) => {
      sinkIds.push(deviceId);
      return Promise.resolve();
    };
  }, CALIBRATION_PROFILE);

  await page.goto('/settings');
  const defaultRadio = page.getByRole('radio', { name: /Default Device/ });
  const headphonesRadio = page.getByRole('radio', { name: /Studio Headphones/ });
  await expect(defaultRadio).toBeChecked({ timeout: 20000 });
  await headphonesRadio.check();
  await expect(headphonesRadio).toBeChecked();

  await page.reload();
  await expect(page.getByRole('radio', { name: /Studio Headphones/ })).toBeChecked({
    timeout: 20000,
  });
  expect(
    await page.evaluate(() => {
      const profiles = JSON.parse(localStorage.getItem('calibration-profiles') ?? '[]') as {
        id: string;
        deviceId: string;
      }[];
      return profiles.find((profile) => profile.id === 'headphones-profile')?.deviceId;
    })
  ).toBe('headphones');

  await page.getByRole('tab', { name: 'Calibration' }).click();
  await page.getByRole('button', { name: 'Activate Studio Profile profile' }).click();
  await page.getByRole('tab', { name: 'Audio' }).click();
  await expect(page.getByRole('radio', { name: /Default Device/ })).toBeChecked();
  expect(
    await page.evaluate(() =>
      (window as unknown as { __settingsSinkIds: string[] }).__settingsSinkIds.at(-1)
    )
  ).toBe('default');
});

test('changed preferences survive reload and are applied on load', async ({ page }) => {
  await page.addInitScript((profile) => {
    localStorage.setItem('calibration-profiles', JSON.stringify([profile]));
    localStorage.setItem('active-calibration-profile', profile.id);

    const output = {
      deviceId: profile.deviceId,
      kind: 'audiooutput',
      label: profile.headphoneModel,
      groupId: 'settings-e2e-group',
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
    Object.assign(AudioContext.prototype, { setSinkId: () => Promise.resolve() });
  }, CALIBRATION_PROFILE);

  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible({
    timeout: 20000,
  });
  await page.getByRole('tab', { name: 'Preferences' }).click();

  await page.getByLabel('Theme').selectOption('light');
  await page.getByLabel('Reduced motion').check();
  await page.getByLabel('High contrast').check();
  await page.getByLabel('Default Session Length').selectOption('45');
  await page.getByLabel(/Show perceptual descriptions/).uncheck();
  await page.getByLabel('Default Sample Rate').selectOption('96000');
  await page.getByLabel('Latency Priority').selectOption('playback');

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-high-contrast', 'true');

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible({
    timeout: 20000,
  });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-high-contrast', 'true');

  await page.getByRole('tab', { name: 'Preferences' }).click();
  await expect(page.getByLabel('Theme')).toHaveValue('light');
  await expect(page.getByLabel('Reduced motion')).toBeChecked();
  await expect(page.getByLabel('High contrast')).toBeChecked();
  await expect(page.getByLabel('Default Session Length')).toHaveValue('45');
  await expect(page.getByLabel(/Show perceptual descriptions/)).not.toBeChecked();
  await expect(page.getByLabel('Default Sample Rate')).toHaveValue('96000');
  await expect(page.getByLabel('Latency Priority')).toHaveValue('playback');

  await page.getByRole('tab', { name: 'Audio' }).click();
  const status = page.getByRole('status', { name: 'Audio Engine Status' });
  await expect(status).toContainText('96 kHz');
  await expect(status).toContainText('Playback');

  const persistedPreferences = await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const request = indexedDB.open('ear-training-db');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const users = await new Promise<
      {
        preferences: Record<string, unknown>;
      }[]
    >((resolve, reject) => {
      const request = db.transaction('user', 'readonly').objectStore('user').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return users[0]?.preferences;
  });
  expect(persistedPreferences).toMatchObject({
    theme: 'light',
    reducedMotion: true,
    highContrast: true,
    sessionLengthMinutes: 45,
    showPerceptualDescriptions: false,
    defaultSampleRate: 96000,
    audioLatencyHint: 'playback',
  });
});
