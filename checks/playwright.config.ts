import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';
// Compiled-artifact checks. Runs from inside the app checkout (copied to <app>/preview-checks). Local server unless TARGET is a hosted URL.
const localChrome = '/usr/bin/google-chrome';
const chromium = !process.env.CI && existsSync(localChrome) ? { launchOptions: { executablePath: localChrome } } : {};
const hosted = !!process.env.TARGET && !process.env.TARGET.startsWith('http://localhost');
export default defineConfig({
  testDir: '.',
  testMatch: 'compiled.spec.ts',
  timeout: 90_000,
  workers: 1,
  retries: 0,                                   // fail closed: no retry turns a failure into a pass
  reporter: [['list'], ['json', { outputFile: `${process.env.OUT ?? 'preview-results'}/results.json` }]],
  outputDir: `${process.env.OUT ?? 'preview-results'}/artifacts`,
  captureGitInfo: { commit: false, diff: false },  // no commit author/email in any evidence (privacy)
  use: { trace: 'retain-on-failure', acceptDownloads: true },
  webServer: hosted ? undefined : { command: 'node preview-checks/serve-dir.mjs', url: 'http://localhost:4190/weight-app/', reuseExistingServer: false, timeout: 20_000, cwd: '..' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...chromium } },
    ...(process.env.CI || process.env.WEBKIT ? [{ name: 'webkit', use: { ...devices['iPhone 15'] } }] : []),
  ],
});
