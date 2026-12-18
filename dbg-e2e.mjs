import { chromium } from '@playwright/test';
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
page.on('console', m => console.log('C[' + m.type() + ']:', m.text().slice(0, 250)));
page.on('pageerror', e => console.log('PAGEERROR:', String(e).slice(0, 500)));
await page.addInitScript(() => {
  localStorage.setItem('calibration-profiles', JSON.stringify([{ id: 'p1', name: 'E2E', deviceId: 'd1', compensationCurve: [], splOffsetDb: 0, measuredAt: 1, confidence: 'manual' }]));
  localStorage.setItem('active-calibration-profile', 'p1');
  window.__diag = { userId: 'u', completedAt: 1, calibrationProfileId: 'p1', thresholds: {}, recommendedModules: [], estimatedSessionTime: 10 };
});
await page.goto('http://localhost:3100/');
for (let i = 0; i < 10; i++) {
  const ok = await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    if (!dbs.some(d => d.name === 'ear-training-db' && (d.version ?? 0) >= 1)) return false;
    const db = await new Promise((res, rej) => { const q = indexedDB.open('ear-training-db'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    const users = await new Promise((res, rej) => { const t = db.transaction('user', 'readonly'); const q = t.objectStore('user').getAll(); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    if (!users.length) { db.close(); return false; }
    await new Promise((res, rej) => { const t = db.transaction('user', 'readwrite'); for (const u of users) { u.diagnosticResult = window.__diag; t.objectStore('user').put(u); } t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
    db.close();
    return true;
  });
  if (ok) break;
  await page.waitForTimeout(500);
}
await page.reload();
await page.waitForTimeout(4000);
await page.goto('http://localhost:3100/module/eq');
await page.waitForTimeout(8000);
console.log('URL:', page.url());
console.log('MAIN len:', (await page.innerHTML('main')).length);
console.log('MAIN tail:', (await page.innerHTML('main')).replace(/\s+/g, ' ').slice(-400));
await browser.close();
