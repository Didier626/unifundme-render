import { test, expect, fixtures as f } from './fixtures';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
});

for (const mode of ['primary', 'fallback', 'false', 'throws']) {
  test(`sharing a campaign with ${mode} copying reports its real result and offers a selectable link`, async ({ page, baseURL }) => {
    await page.addInitScript(mode => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async (value: string) => {
          if (mode !== 'primary') throw new Error('Permission denied');
          sessionStorage.setItem('copied-link', value);
        },
      } });
      document.execCommand = command => {
        if (command !== 'copy') return false;
        const input = document.activeElement as HTMLInputElement;
        const selected = input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0);
        if (mode === 'throws') throw new Error('Copy unavailable');
        if (mode === 'fallback') sessionStorage.setItem('copied-link', selected);
        return mode === 'fallback';
      };
    }, mode);
    await page.goto('/campaign/' + f.campaigns.published);
    await page.getByRole('button', { name: /^Compartir campaña$/i }).click();
    const dialog = page.getByRole('dialog', { name: 'Compartir campaña', exact: true });
    const input = dialog.getByRole('textbox', { name: 'Enlace de la campaña', exact: true });
    const url = baseURL + '/campaign/' + f.campaigns.published;
    await expect(input).toHaveValue(url);
    await dialog.getByRole('button', { name: 'Copiar', exact: true }).click();
    if (mode === 'primary' || mode === 'fallback') {
      await expect(dialog.getByRole('button', { name: '¡Copiado!', exact: true })).toBeVisible();
      await expect(dialog.getByRole('alert')).toHaveCount(0);
      expect(await page.evaluate(() => sessionStorage.getItem('copied-link'))).toBe(url);
    } else {
      await expect(dialog.getByRole('alert')).toContainText('cópialo manualmente');
      await expect(dialog.getByRole('button', { name: '¡Copiado!', exact: true })).toHaveCount(0);
      await expect(input).toBeFocused();
      expect(await input.evaluate((element: HTMLInputElement) => element.value.slice(element.selectionStart ?? 0, element.selectionEnd ?? 0))).toBe(url);
      expect(await page.evaluate(() => sessionStorage.getItem('copied-link'))).toBeNull();
      await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async (value: string) => { sessionStorage.setItem('copied-link', value); },
      } }));
      await dialog.getByRole('button', { name: 'Copiar', exact: true }).click();
      await expect(dialog.getByRole('button', { name: '¡Copiado!', exact: true })).toBeVisible();
      await expect(dialog.getByRole('alert')).toHaveCount(0);
      expect(await page.evaluate(() => sessionStorage.getItem('copied-link'))).toBe(url);
    }
    await dialog.getByRole('button', { name: 'Cerrar', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  });
}
