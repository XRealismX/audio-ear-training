import { test, expect } from '@playwright/test';

/** Shape of the production web app manifest served at /manifest.webmanifest. */
interface WebAppManifest {
  name: string;
  display: string;
  theme_color: string;
  icons: Array<{ src?: string; sizes?: string; type?: string; purpose?: string }>;
}

test('production PWA supplies install metadata and reloads offline with local data intact', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Adaptive Ear Training/ })).toBeVisible({
    timeout: 20000,
  });

  const manifest = await page.evaluate(async () => {
    const href = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.href;
    if (!href) throw new Error('Manifest link is missing');
    const response = await fetch(href);
    return response.json() as Promise<WebAppManifest>;
  });
  expect(manifest).toMatchObject({
    name: 'Audio Ear Training',
    display: 'standalone',
    theme_color: '#0f172a',
  });
  expect(manifest.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ sizes: '192x192' }),
      expect.objectContaining({ sizes: '512x512' }),
    ])
  );

  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    localStorage.setItem('pwa-offline-check', 'saved-locally');
  });
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await page.goto('/offline');
  await expect(
    page.getByText("You're offline. Training data saved locally.", { exact: true })
  ).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Offline training' })).toBeVisible({
    timeout: 20000,
  });
  await expect(
    page.getByText("You're offline. Training data saved locally.", { exact: true })
  ).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('pwa-offline-check'))).toBe(
    'saved-locally'
  );

  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Adaptive Ear Training/ })).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByRole('note', { name: 'Offline status' })).toContainText(
    "You're offline. Training data saved locally."
  );
});

test('beforeinstallprompt opens the browser install flow and appinstalled clears the prompt', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Adaptive Ear Training/ })).toBeVisible({
    timeout: 20000,
  });

  await page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: string; platform: string }>;
    };
    event.prompt = () => {
      (window as unknown as { __installPromptShown: boolean }).__installPromptShown = true;
      return Promise.resolve();
    };
    event.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });
    window.dispatchEvent(event);
  });

  const installButton = page.getByRole('button', { name: 'Install app' });
  await expect(installButton).toBeVisible();
  await installButton.click();
  await page.waitForFunction(
    () => (window as unknown as { __installPromptShown?: boolean }).__installPromptShown === true
  );
  await expect(installButton).toHaveCount(0);

  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await expect(page.getByRole('button', { name: 'Install app' })).toHaveCount(0);
});
