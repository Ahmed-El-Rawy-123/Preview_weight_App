/* Fail-closed runtime checks of a COMPILED Weight artifact (PREVIEW-SETUP v2 §5: S-1…S-6, ISO-1…ISO-4).
   EXPECT=preview    → the artifact must use only preview storage, caches, manifest and marker.
   EXPECT=production → the artifact must use only production names (check P-1, run on the production flavour).
   TARGET = base URL of the artifact (local server or the hosted preview). Synthetic data only.
   Uses the standard page fixture (one fresh context per test), like the app's own e2e suite, on Chromium and WebKit. */
import { test, expect, type Page } from '@playwright/test';
import { importFile } from '../e2e/helpers';

const EXPECT = process.env.EXPECT;
if (EXPECT !== 'preview' && EXPECT !== 'production') throw new Error('EXPECT must be preview or production'); // fail closed
const PV = EXPECT === 'preview';
const MINE = PV ? ['weight-preview', 'weight-preview-snapshots'] : ['weight', 'weight-snapshots'];
const OTHER = PV ? ['weight', 'weight-snapshots'] : ['weight-preview', 'weight-preview-snapshots'];
const TARGET = process.env.TARGET ?? 'http://localhost:4190/weight-app/';
const BLANK = `${TARGET}__blank__`; // same-origin HTML (404) page that runs no app code

const dbNames = (page: Page) => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).sort());

/** Raw dump of a database (version, stores, every row) with no Dexie involved. */
const rawDump = (page: Page, name: string) => page.evaluate((n) => new Promise<string>((res, rej) => {
  const r = indexedDB.open(n);
  r.onerror = () => rej(r.error);
  r.onsuccess = () => {
    const db = r.result; const names = [...db.objectStoreNames].sort(); const out: Record<string, unknown> = { version: db.version, stores: names };
    if (!names.length) { db.close(); return res(JSON.stringify(out)); }
    const tx = db.transaction(names, 'readonly'); let left = names.length;
    for (const s of names) { const q = tx.objectStore(s).getAll(); q.onsuccess = () => { out[s] = q.result; if (--left === 0) { db.close(); res(JSON.stringify(out)); } }; }
  };
}), name);

/** Plant a synthetic database under the OTHER flavour's name, in this origin, before the app runs. */
const plant = (page: Page, name: string) => page.evaluate((n) => new Promise<void>((res, rej) => {
  const r = indexedDB.open(n, 10);
  r.onupgradeneeded = () => { r.result.createObjectStore('sets', { keyPath: 'id' }).put({ id: 'canary', weightKg: 12.5, reps: 7, note: 'synthetic canary' }); };
  r.onerror = () => rej(r.error);
  r.onsuccess = () => { r.result.close(); res(); };
}), name);

test('compiled artifact: S-6, S-1, S-5/ISO-1, S-2, S-3, S-4', async ({ page }) => {
  const canary = !process.env.NO_CANARY;
  let before = '';
  await test.step('ISO-1 setup: plant the other flavour\'s database (synthetic canary) in this origin', async () => {
    await page.goto(BLANK);
    if (canary) { await plant(page, OTHER[0]); before = await rawDump(page, OTHER[0]); }
  });

  await test.step('S-6 flavour marker, title and version', async () => {
    await page.goto(`${TARGET}?e2e`);
    await expect(page.getByTestId('today-date')).toBeVisible({ timeout: 30_000 });
    await expect.soft(page.getByTestId('preview-marker')).toHaveCount(PV ? 1 : 0);
    await expect.soft(page).toHaveTitle(PV ? 'Weight Preview' : 'Weight');
    await page.goto(`${TARGET}?e2e#/more`);
    expect.soft((await page.getByTestId('app-version').textContent()) ?? '').toMatch(PV ? /-preview\b/ : /^Version \d+\.\d+\.\d+ ·/);
  });

  await test.step('S-1 databases after start, import, backup and restore (snapshot path)', async () => {
    const f = importFile();
    if (f.real) throw new Error('refusing: a real personal import file is present'); // never use personal data
    await page.goto(`${TARGET}?e2e#/import`);
    let chooser = page.waitForEvent('filechooser');
    await page.getByTestId('import-pick').click();
    await (await chooser).setFiles(f.path);
    await page.getByTestId('import-confirm').click();
    await expect(page.getByTestId('import-state')).toHaveText('Imported');
    await page.goto(`${TARGET}?e2e#/backup`);
    const dl = page.waitForEvent('download');
    await page.getByTestId('backup-now').click();
    const file = await (await dl).path();
    await expect(page.getByTestId('backup-msg')).toContainText('Backup created');
    await page.evaluate(async () => { const db = (window as any).__weightDb; const s = await db.sets.toCollection().first(); await db.sets.update(s.id, { weightKg: 999 }); });
    chooser = page.waitForEvent('filechooser');
    await page.getByTestId('restore-pick').click();
    await (await chooser).setFiles(file);
    await expect(page.getByTestId('restore-preview')).toBeVisible();
    await page.getByTestId('restore-go').click();
    await page.getByTestId('confirm-sheet-confirm').click();
    await expect(page.getByTestId('backup-msg')).toContainText('Restored');
    expect.soft(await dbNames(page)).toEqual((canary ? [...MINE, OTHER[0]] : [...MINE]).sort()); // own two (+ canary), nothing else
    expect.soft(JSON.parse(await rawDump(page, MINE[1])).stores.length).toBeGreaterThan(0);      // snapshot DB really used
  });

  await test.step('S-5 / ISO-1 the other flavour\'s database is untouched (raw identity)', async () => {
    if (canary) expect.soft(await rawDump(page, OTHER[0])).toBe(before);
  });

  await test.step('S-2 service worker scope and script', async () => {
    await page.goto(`${TARGET}?e2e`);
    const reg = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return { scope: r.scope, script: r.active?.scriptURL ?? '' }; });
    expect.soft(reg.scope).toBe(TARGET);
    expect.soft(reg.script).toBe(`${TARGET}sw.js`);
  });

  await test.step('S-3 cache names', async () => {
    await expect.poll(() => page.evaluate(async () => (await caches.keys()).length), { timeout: 30_000 }).toBeGreaterThan(0);
    const keys = await page.evaluate(() => caches.keys());
    for (const k of keys) expect.soft(PV ? k.startsWith('weight-preview-') : !k.includes('weight-preview'), `cache ${k}`).toBe(true);
  });

  await test.step('S-4 web app manifest', async () => {
    const m = await page.evaluate(async (t) => (await fetch(`${t}manifest.webmanifest`, { cache: 'no-store' })).json(), TARGET);
    expect.soft(m.name).toBe(PV ? 'Weight Preview' : 'Weight');
    expect.soft(m.id).toBe(PV ? './?preview' : './');
    expect.soft(m.scope).toBe('./');
    for (const i of m.icons) expect.soft((i.src as string).startsWith(PV ? 'icons/preview-' : 'icons/icon-')).toBe(true);
  });
});

test('S-1b recovery path stays inside the flavour (newer database refused, nothing else created)', async ({ page }) => {
  await page.goto(BLANK);
  await page.evaluate((n) => new Promise<void>((res) => { const r = indexedDB.open(n, 99); r.onsuccess = () => { r.result.close(); res(); }; }), MINE[0]);
  await page.goto(`${TARGET}?e2e`);
  await expect(page.getByTestId('recovery-body')).toBeVisible({ timeout: 30_000 });
  expect.soft(await dbNames(page)).toEqual([MINE[0]]);
  expect.soft(JSON.parse(await rawDump(page, MINE[0])).version).toBe(99);
});
