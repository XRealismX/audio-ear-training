import { test, expect } from '@playwright/test';

test('normal autoplay policy allows the journey and defers audio assets until the user starts', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const state = ((
      window as unknown as {
        __autoplayCheck: { contexts: number; wasmRequests: number };
      }
    ).__autoplayCheck = { contexts: 0, wasmRequests: 0 });

    const NativeAudioContext = window.AudioContext;
    window.AudioContext = class extends NativeAudioContext {
      constructor(options?: AudioContextOptions) {
        super(options);
        state.contexts += 1;
      }
    };

    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (String(input).includes('.wasm')) state.wasmRequests += 1;
      return nativeFetch(input, init);
    };

    const output = {
      deviceId: 'default',
      kind: 'audiooutput',
      label: 'Sony MDR-7506',
      groupId: 'autoplay-output',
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
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __autoplayCheck: { contexts: number } }).__autoplayCheck.contexts
    )
  ).toBe(0);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __autoplayCheck: { wasmRequests: number } }).__autoplayCheck
          .wasmRequests
    )
  ).toBe(0);

  await page.getByRole('link', { name: /Start Free Assessment/ }).click();
  await expect(page.getByRole('heading', { name: 'Select Your Audio Output' })).toBeVisible({
    timeout: 20000,
  });
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          (window as unknown as { __autoplayCheck: { contexts: number } }).__autoplayCheck.contexts
      )
    )
    .toBe(1);
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          (window as unknown as { __autoplayCheck: { wasmRequests: number } }).__autoplayCheck
            .wasmRequests
      )
    )
    .toBe(1);

  await page.getByRole('radio', { name: /Sony MDR-7506/ }).check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Headphone Calibration' })).toBeVisible();
});
