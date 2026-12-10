import { defineConfig } from '@playwright/test';
import base from '../../playwright.config';
import { fileURLToPath } from 'node:url';

const output = fileURLToPath(new URL('../../../output/evidencias/sqa-2026-12-08/', import.meta.url));

export default defineConfig({
  ...base,
  testDir: '.',
  outputDir: output + 'capturas',
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: output + 'reporte-muestra' }],
    ['json', { outputFile: output + 'muestra.json' }],
  ],
});
