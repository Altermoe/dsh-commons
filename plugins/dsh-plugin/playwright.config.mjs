import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  outputDir: '../../.data/panel-preview-tests',
  use: {
    channel: process.env.DSHC_PREVIEW_BROWSER_CHANNEL,
    viewport: { width: 1280, height: 960 },
  },
});
