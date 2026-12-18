import { test, expect } from '@playwright/test';

test('complete onboarding saves a profile, survives refresh, and opens the diagnostic', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const output = {
      deviceId: 'default',
      kind: 'audiooutput',
      label: 'Sony MDR-7506',
      groupId: 'e2e-output',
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

    const sinkIds: string[] = [];
    (window as unknown as { __sinkIds: string[] }).__sinkIds = sinkIds;
    AudioContext.prototype.setSinkId = function (sinkId: string) {
      sinkIds.push(sinkId);
      return Promise.resolve();
    };

    const playedRms: number[] = [];
    (window as unknown as { __playedRms: number[] }).__playedRms = playedRms;
    const originalStart = Reflect.get(AudioBufferSourceNode.prototype, 'start');
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer) {
        let sumSquares = 0;
        let count = 0;
        for (let channel = 0; channel < this.buffer.numberOfChannels; channel++) {
          const samples = this.buffer.getChannelData(channel);
          for (let index = 0; index < samples.length; index++) {
            sumSquares += samples[index] * samples[index];
            count++;
          }
        }
        playedRms.push(Math.sqrt(sumSquares / Math.max(1, count)));
      }
      return originalStart.apply(this, args);
    };
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Adaptive Ear Training/ })).toBeVisible({
    timeout: 20000,
  });
  await page.getByRole('link', { name: /Start Free Assessment/ }).click();

  await expect(page).toHaveURL(/\/onboarding$/);
  const continueButton = page.getByRole('button', { name: 'Continue' });
  await expect(continueButton).toBeDisabled();
  await page.getByRole('radio', { name: /Sony MDR-7506/ }).check();
  await expect(continueButton).toBeEnabled();
  await continueButton.click();

  await expect(page.getByRole('heading', { name: 'Headphone Calibration' })).toBeVisible();
  await expect(page.getByText('Match Found: Sony MDR-7506')).toBeVisible();
  await expect(page.getByText(/Confidence: 85%/)).toBeVisible();
  await page.getByRole('button', { name: 'Apply & Continue' }).click();

  await expect(page.getByRole('heading', { name: 'SPL Calibration' })).toBeVisible();
  await page.goto('/settings');
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole('heading', { name: 'SPL Calibration' })).toBeVisible({
    timeout: 20000,
  });
  const splInput = page.getByRole('spinbutton', { name: 'Measured SPL (dB SPL)' });
  await splInput.fill('81.5');
  await page.reload();

  await expect(page.getByRole('heading', { name: 'SPL Calibration' })).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByRole('spinbutton', { name: 'Measured SPL (dB SPL)' })).toHaveValue('81.5');
  await page.waitForFunction(
    () => (window as unknown as { __sinkIds: string[] }).__sinkIds.length >= 1
  );
  await page.getByRole('button', { name: /Play -20 dBFS Pink Noise/ }).click();
  await expect(page.getByRole('button', { name: /Playing Pink Noise/ })).toBeDisabled();
  await page.waitForFunction(
    () => (window as unknown as { __playedRms: number[] }).__playedRms.length > 0
  );
  const pinkNoiseRms = await page.evaluate(
    () => (window as unknown as { __playedRms: number[] }).__playedRms[0]
  );
  expect(pinkNoiseRms).toBeCloseTo(0.1, 5);
  await page.getByRole('button', { name: 'Complete Setup' }).click();

  await expect(page.getByRole('heading', { name: "You're Ready!" })).toBeVisible();
  await expect(page.getByText('Sony MDR-7506 Setup')).toBeVisible();
  await expect(page.getByText('2.5 dB', { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: "You're Ready!" })).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByText('Sony MDR-7506 Setup')).toBeVisible();
  await expect(page.getByText('2.5 dB', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Start Diagnostic Assessment' }).click();
  await expect(page).toHaveURL(/\/diagnostic$/);
  await expect(page.getByRole('heading', { name: 'Diagnostic Assessment' })).toBeVisible();
});
