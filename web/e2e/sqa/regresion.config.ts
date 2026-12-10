import { defineConfig } from '@playwright/test';
import base from '../../playwright.config';
import { fileURLToPath } from 'node:url';

const output = fileURLToPath(new URL('../../../output/evidencias/sqa-2026-12-08/', import.meta.url));

export default defineConfig({
  ...base,
  testDir: '../tests',
  outputDir: output + 'capturas-regresion',
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: output + 'reporte-regresion' }],
    ['json', { outputFile: output + 'regresion.json' }],
  ],
});
