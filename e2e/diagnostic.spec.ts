import { test, expect, type Page } from '@playwright/test';

async function completeOnboarding(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Adaptive Ear Training/ })).toBeVisible({
    timeout: 20000,
  });
  await page.getByRole('link', { name: /Start Free Assessment/ }).click();
  await page.getByRole('radio', { name: /Sony MDR-7506/ }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Apply & Continue' }).click();
  await page.getByRole('spinbutton', { name: 'Measured SPL (dB SPL)' }).fill('81.5');
  await page.getByRole('button', { name: 'Complete Setup' }).click();
  await page.getByRole('button', { name: 'Start Diagnostic Assessment' }).click();
  await expect(page).toHaveURL(/\/diagnostic$/);
  await page.getByRole('button', { name: 'Start Assessment' }).click();
}

async function verifyDomainAudio(page: Page, domain: string) {
  await page.evaluate(() => {
    (window as unknown as { __diagnosticBuffers: AudioBuffer[] }).__diagnosticBuffers = [];
  });
  if (domain === 'Source Identification') {
    const playSource = page.getByRole('button', { name: 'Play Source' });
    await playSource.click();
    await expect(playSource).toBeEnabled({ timeout: 5000 });
    const count = await page.evaluate(
      () => (window as unknown as { __diagnosticBuffers: AudioBuffer[] }).__diagnosticBuffers.length
    );
    expect(count).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(
      false
    );
    return;
  }

  const playButtons = page.getByRole('button', { name: /Play Interval/ });
  const intervalCount = await playButtons.count();
  for (let interval = 0; interval < intervalCount; interval++) {
    await playButtons.nth(interval).click();
    if (interval + 1 < intervalCount) {
      await expect(playButtons.nth(interval + 1)).toBeEnabled({ timeout: 5000 });
    }
  }
  await expect(playButtons.first()).toBeEnabled({ timeout: 5000 });

  const audio = await page.evaluate(() => {
    const buffers = (window as unknown as { __diagnosticBuffers: AudioBuffer[] })
      .__diagnosticBuffers;
    if (buffers.length < 2) return { count: buffers.length, different: false };
    const [first, ...others] = buffers;
    let different = false;
    for (const other of others) {
      different ||= first.numberOfChannels !== other.numberOfChannels;
      for (let channel = 0; channel < first.numberOfChannels && !different; channel++) {
        const a = first.getChannelData(channel);
        const b = other.getChannelData(channel);
        for (let index = 0; index < Math.min(a.length, b.length); index++) {
          if (Math.abs(a[index] - b[index]) > 1e-7) {
            different = true;
            break;
          }
        }
      }
      if (different) break;
    }
    return { count: buffers.length, different };
  });
  expect(audio.count).toBeGreaterThanOrEqual(2);
  if (domain !== 'Timbre Discrimination') expect(audio.different).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(
    false
  );
}

async function verifyAnswerAudio(page: Page, domain: string) {
  // Scope to the sr-only feedback announcement: the visualizer can render a
  // second role="status" element (reduced-motion notice).
  const announcement = (await page.locator('p.sr-only[role="status"]').textContent()) ?? '';
  const correctLabel = announcement.match(/correct answer was ([AB1234])/)?.[1];
  expect(correctLabel).toBeDefined();

  if (domain === 'Source Identification') {
    expect(['1', '2', '3', '4']).toContain(correctLabel);
    return;
  }

  const result = await page.evaluate(
    ({ domain, correctLabel }) => {
      const buffers = (window as unknown as { __diagnosticBuffers: AudioBuffer[] })
        .__diagnosticBuffers;
      const labels = buffers.length === 2 ? ['A', 'B'] : ['1', '2', '3'];
      const correctIndex = labels.indexOf(correctLabel!);
      const correct = buffers[correctIndex];
      const references = buffers.filter((_, index) => index !== correctIndex);
      const channels = (buffer: AudioBuffer) =>
        Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
          buffer.getChannelData(channel)
        );
      const identical = (a: AudioBuffer, b: AudioBuffer) => {
        const aChannels = channels(a);
        const bChannels = channels(b);
        return aChannels.every((samples, channel) =>
          samples.every((sample, index) => sample === bChannels[channel][index])
        );
      };
      if (domain === 'Timbre Discrimination') {
        const matches = identical(buffers[0], buffers[1]);
        return {
          correctDiffers: correctLabel === 'A' ? matches : !matches,
          referencesMatch: true,
          directionValid: true,
        };
      }
      const rms = (buffer: AudioBuffer) => {
        let energy = 0;
        let count = 0;
        for (const samples of channels(buffer)) {
          for (const sample of samples) {
            energy += sample * sample;
            count++;
          }
        }
        return Math.sqrt(energy / Math.max(1, count));
      };
      const referenceRms =
        references.reduce((sum, buffer) => sum + rms(buffer), 0) / references.length;
      let directionValid = true;
      if (domain === 'Level / Loudness') directionValid = rms(correct) > referenceRms;
      if (domain === 'Dynamics Perception') directionValid = rms(correct) < referenceRms;
      if (domain === 'Spatial Imaging') {
        const panEnergy = (buffer: AudioBuffer) => {
          const left = buffer.getChannelData(0);
          const right = buffer.getChannelData(1);
          let difference = 0;
          for (let index = 0; index < left.length; index++) {
            difference += (left[index] - right[index]) ** 2;
          }
          return difference;
        };
        directionValid = panEnergy(correct) > Math.max(...references.map(panEnergy));
      }
      return {
        correctDiffers: references.every((reference) => !identical(correct, reference)),
        referencesMatch: references.every((reference) => identical(reference, references[0])),
        directionValid,
      };
    },
    { domain, correctLabel }
  );
  expect(result.correctDiffers).toBe(true);
  expect(result.referencesMatch).toBe(true);
  expect(result.directionValid).toBe(true);
}

test('onboarding → ten-domain diagnostic → results → persistent dashboard', async ({ page }) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    Date.now = () => 1700000000000;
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
    AudioContext.prototype.setSinkId = function () {
      return Promise.resolve();
    };

    (window as unknown as { __diagnosticBuffers: AudioBuffer[] }).__diagnosticBuffers = [];
    const originalStart = Reflect.get(AudioBufferSourceNode.prototype, 'start');
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer) {
        (window as unknown as { __diagnosticBuffers: AudioBuffer[] }).__diagnosticBuffers.push(
          this.buffer
        );
      }
      return originalStart.apply(this, args);
    };
  });

  await completeOnboarding(page);
  const resultsHeading = page.getByRole('heading', { name: 'Diagnostic Complete' });
  const testedDomains = new Set<string>();

  for (let guard = 0; guard < 400; guard++) {
    if (await resultsHeading.isVisible()) break;
    const choice = page
      .getByRole('radiogroup', {
        name: /Which interval changed|Was the timbre the same or different|Which source was played/,
      })
      .getByRole('radio')
      .first();
    if (!(await choice.isVisible())) {
      const skip = page.getByRole('button', { name: 'Skip — start scored trials' });
      if (await skip.isVisible()) {
        await skip.click();
        continue;
      }
      await expect(choice.or(resultsHeading).or(skip)).toBeVisible({ timeout: 5000 });
      continue;
    }

    const domain = await page.locator('h2').first().textContent();
    const isNewDomain = !!domain && !testedDomains.has(domain);
    if (domain && isNewDomain) {
      testedDomains.add(domain);
      await verifyDomainAudio(page, domain);
    }

    await choice.click();
    if (domain && isNewDomain) await verifyAnswerAudio(page, domain);
    if (domain === 'Temporal Resolution') {
      await expect(page.getByText(/Tone modulated at/)).toHaveCount(0);
    }
    const nextTrial = page.getByRole('button', { name: 'Next Trial' });
    if (await nextTrial.isVisible()) {
      await nextTrial.click();
    } else {
      // The final trial of a domain auto-advances to its intro screen.
      const skip = page.getByRole('button', { name: 'Skip — start scored trials' });
      await expect(choice.or(resultsHeading).or(skip)).toBeVisible({ timeout: 5000 });
    }
  }

  await expect(resultsHeading).toBeVisible({ timeout: 10000 });
  await expect(resultsHeading).toBeFocused();
  expect(testedDomains.size).toBe(10);
  expect(testedDomains.has('Timbre Discrimination')).toBe(true);
  expect(testedDomains.has('Source Identification')).toBe(true);
  await expect(page.getByText(/95% CI \[/)).toHaveCount(10);
  await expect(page.getByRole('heading', { name: 'Recommended Training Path' })).toBeVisible();
  await expect(
    page.getByText(/EQ Trainer|Dynamics Trainer|Spatial Imaging|Level \/ Loudness/).first()
  ).toBeVisible();

  const hasHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  expect(hasHorizontalOverflow).toBe(false);

  await page.getByRole('button', { name: 'View Dashboard' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 20000 });
});
