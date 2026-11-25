import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  outputDir: '../../.data/panel-preview-tests',
  projects: [
    { name: 'preview', testIgnore: 'onboarding.spec.mjs' },
    { name: 'onboarding', testMatch: 'onboarding.spec.mjs' },
  ],
  use: {
    channel: process.env.DSHC_PREVIEW_BROWSER_CHANNEL,
    viewport: { width: 1280, height: 960 },
  },
});
