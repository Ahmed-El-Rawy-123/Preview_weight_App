/* Fail-closed runtime checks of a COMPILED Weight artifact (PREVIEW-SETUP v2 §5: S-1…S-6, ISO-1…ISO-4).
   EXPECT=preview    → the artifact must use only preview storage, caches, manifest and marker.
   EXPECT=production → the artifact must use only production names (check P-1, run on the production flavour).
   TARGET = base URL of the artifact (local server or the hosted preview). Synthetic data only. */
import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import { importFile } from '../e2e/helpers';

const EXPECT = process.env.EXPECT;
if (EXPECT !== 'preview' && EXPECT !== 'production') throw new Error('EXPECT must be preview or production'); // fail closed
const PV = EXPECT === 'preview';
const MINE = PV ? ['weight-preview', 'weight-preview-snapshots'] : ['weight', 'weight-snapshots'];
const OTHER = PV ? ['weight', 'weight-snapshots'] : ['weight-preview', 'weight-preview-snapshots'];
const TARGET = process.env.TARGET ?? 'http://localhost:4190/weight-app/';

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

async function boot(page: Page) {
  await page.goto(`${TARGET}?e2e`);
  await expect(page.getByTestId('today-date')).toBeVisible({ timeout: 20_000 });
}

async function importSynthetic(page: Page) {
  const f = importFile();
  if (f.real) throw new Error('refusing: a real personal import file is present'); // never use personal data
  await page.goto(`${TARGET}?e2e#/import`);
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('import-pick').click();
  await (await chooser).setFiles(f.path);
  await page.getByTestId('import-confirm').click();
  await expect(page.getByTestId('import-state')).toHaveText('Imported');
}

test.describe.configure({ mode: 'default' });
let ctx: BrowserContext; let page: Page; let canaryBefore = '';

test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ serviceWorkers: 'allow' });
  page = await ctx.newPage();
  // ISO-1/ISO-4 (S-5): the other flavour's database already exists in this same origin, with a synthetic canary row
  await page.goto(`${TARGET}__blank__`);              // a same-origin HTML page (404) that runs no app code; WebKit downloads a .webmanifest instead of loading it
  if (process.env.NO_CANARY) return;                    // negative-build diagnostics only: shows which S-check catches the fault
  await plant(page, OTHER[0]);
  canaryBefore = await rawDump(page, OTHER[0]);
});
test.afterAll(async () => { await ctx?.close(); });

test('S-6 flavour marker and version', async () => {
  await boot(page);
  await expect(page.getByTestId('preview-marker')).toHaveCount(PV ? 1 : 0);
  await expect(page).toHaveTitle(PV ? 'Weight Preview' : 'Weight');
  await page.goto(`${TARGET}?e2e#/more`);
  const v = await page.getByTestId('app-version').textContent();
  expect(v ?? '').toMatch(PV ? /-preview\b/ : /^Version \d+\.\d+\.\d+ ·/);
});

test('S-1 databases after start, import, backup, restore (snapshot) and recovery', async () => {
  await importSynthetic(page);
  await page.goto(`${TARGET}?e2e#/backup`);
  const dl = page.waitForEvent('download');
  await page.getByTestId('backup-now').click();
  const file = await (await dl).path();
  await expect(page.getByTestId('backup-msg')).toContainText('Backup created');
  // change data, then restore → the restore path takes a snapshot in the snapshot database
  await page.evaluate(async () => { const db = (window as any).__weightDb; const s = await db.sets.toCollection().first(); await db.sets.update(s.id, { weightKg: 999 }); });
  let chooser = page.waitForEvent('filechooser');
  await page.getByTestId('restore-pick').click();
  await (await chooser).setFiles(file);
  await expect(page.getByTestId('restore-preview')).toBeVisible();
  await page.getByTestId('restore-go').click();
  await page.getByTestId('confirm-sheet-confirm').click();
  await expect(page.getByTestId('backup-msg')).toContainText('Restored');
  const names = await dbNames(page);
  expect(names).toEqual((process.env.NO_CANARY ? [...MINE] : [...MINE, OTHER[0]]).sort()); // own two + the planted canary, nothing else
  expect(JSON.parse(await rawDump(page, MINE[1])).stores.length).toBeGreaterThan(0); // snapshot DB really used
});

test('S-5 / ISO-1 the other flavour\'s database is untouched (raw identity)', async () => {
  expect(await rawDump(page, OTHER[0])).toBe(canaryBefore);
});

test('S-2 service worker scope and script', async () => {
  await page.goto(`${TARGET}?e2e`);
  const reg = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return { scope: r.scope, script: r.active?.scriptURL ?? '' }; });
  expect(reg.scope).toBe(TARGET);
  expect(reg.script).toBe(`${TARGET}sw.js`);
});

test('S-3 cache names', async () => {
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).length), { timeout: 20_000 }).toBeGreaterThan(0);
  const keys = await page.evaluate(() => caches.keys());
  if (PV) for (const k of keys) expect(k.startsWith('weight-preview-')).toBe(true);
  else for (const k of keys) expect(k.includes('weight-preview')).toBe(false);
});

test('S-4 web app manifest', async () => {
  const m = await page.evaluate(async (t) => (await fetch(`${t}manifest.webmanifest`, { cache: 'no-store' })).json(), TARGET);
  expect(m.name).toBe(PV ? 'Weight Preview' : 'Weight');
  expect(m.id).toBe(PV ? './?preview' : './');
  expect(m.scope).toBe('./');
  for (const i of m.icons) expect((i.src as string).startsWith(PV ? 'icons/preview-' : 'icons/icon-')).toBe(true);
});

test('S-1b recovery path stays inside the flavour (newer database refused, nothing else created)', async ({ browser }) => {
  const c = await browser.newContext({ serviceWorkers: 'block' });
  const p = await c.newPage();
  await p.goto(`${TARGET}__blank__`);
  await p.evaluate((n) => new Promise<void>((res) => { const r = indexedDB.open(n, 99); r.onsuccess = () => { r.result.close(); res(); }; }), MINE[0]);
  await p.goto(`${TARGET}?e2e`);
  await expect(p.getByTestId('recovery-body')).toBeVisible({ timeout: 20_000 });
  expect(await dbNames(p)).toEqual([MINE[0]]);
  expect(JSON.parse(await rawDump(p, MINE[0])).version).toBe(99);
  await c.close();
});
