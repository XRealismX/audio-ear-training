import { chromium } from '@playwright/test';
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const page = await browser.newPage();
page.on('console', m => { const t = m.text(); if (!/React Router|React DevTools|vite\]/.test(t)) console.log('C[' + m.type() + ']:', t.slice(0, 200)); });
page.on('pageerror', e => console.log('PAGEERROR:', String(e).slice(0, 300)));

const CAL_PROFILE = { id: 'e2e-profile', name: 'E2E Headphones', deviceId: 'e2e-device', compensationCurve: [{ type: 'peaking', frequency: 1000, Q: 1, gain: 0 }], splOffsetDb: 0, measuredAt: Date.now(), confidence: 'manual' };
const DIAGNOSTIC_RESULT = { userId: 'e2e-user', completedAt: Date.now(), calibrationProfileId: 'e2e-profile', thresholds: { frequency: { value: 0.5, standardError: 0.1, confidence: 0.8, trials: 10, method: 'quest' } }, recommendedModules: [{ moduleId: 'eq', priority: 1, reason: 'e2e seed', estimatedSessionsToImprove: 3 }], estimatedSessionTime: 15 };

await page.addInitScript(([profile, diag]) => {
  localStorage.setItem('calibration-profiles', JSON.stringify([profile]));
  localStorage.setItem('active-calibration-profile', profile.id);
  window.__e2eDiagnostic = diag;
}, [CAL_PROFILE, DIAGNOSTIC_RESULT]);

await page.goto('http://localhost:3300/');

async function patchFn() {
  const dbs = await indexedDB.databases();
  if (!dbs.some(d => d.name === 'ear-training-db' && (d.version ?? 0) >= 1)) return false;
  const db = await new Promise((resolve, reject) => { const req = indexedDB.open('ear-training-db'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
  const users = await new Promise((resolve, reject) => { const tx = db.transaction('user', 'readonly'); const r = tx.objectStore('user').getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  if (users.length === 0) { db.close(); return false; }
  const diag = window.__e2eDiagnostic;
  await new Promise((resolve, reject) => { const tx = db.transaction('user', 'readwrite'); for (const u of users) { u.diagnosticResult = diag; tx.objectStore('user').put(u); } tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
  db.close();
  return true;
}

for (let attempt = 0; attempt < 6; attempt++) {
  const patched = await page.waitForFunction(patchFn, undefined, { timeout: 15000, polling: 400 }).then(() => true).catch(e => { console.log('waitForFunction err:', String(e).slice(0, 150)); return false; });
  console.log('attempt', attempt, 'patched:', patched);
  if (patched) {
    await page.reload();
    await page.waitForTimeout(2500);
    const body = (await page.textContent('body')) ?? '';
    console.log('body after reload:', JSON.stringify(body.replace(/\s+/g, ' ').slice(0, 200)));
    if (body.includes('Dashboard') || body.includes('EQ Trainer')) break;
  }
  await page.reload();
  await page.waitForTimeout(1500);
}
await page.goto('http://localhost:3300/module/eq');
await page.waitForTimeout(6000);
console.log('EQ url:', page.url());
console.log('EQ main text:', JSON.stringify((await page.textContent('main'))?.replace(/\s+/g, ' ').slice(0, 300)));
await browser.close();
