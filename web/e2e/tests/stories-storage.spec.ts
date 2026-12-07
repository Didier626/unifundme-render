import { test, expect } from './fixtures';

for (const mode of ['invalid', 'security', 'quota'] as const) {
  test(`stories remain usable with ${mode} local storage`, async ({ page, baseURL }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort());
    await page.addInitScript(mode => {
      const key = 'cf_story_seen';
      if (mode === 'invalid') localStorage.setItem(key, 'null');
      const read = Storage.prototype.getItem;
      const write = Storage.prototype.setItem;
      Storage.prototype.getItem = function (name) {
        if (name === key && mode === 'security') throw new DOMException('Storage blocked', 'SecurityError');
        return read.call(this, name);
      };
      Storage.prototype.setItem = function (name, value) {
        if (name === key && mode !== 'invalid') throw new DOMException('Storage blocked', mode === 'quota' ? 'QuotaExceededError' : 'SecurityError');
        return write.call(this, name, value);
      };
    }, mode);
    await page.route('**/api/v1/campaigns/public/updates/recent', route => route.fulfill({ json: {
      data: ['a', 'b'].map(id => ({
        campaignId: id, campaignTitle: `Campaña ${id}`, entrepreneurName: 'Autora',
        entrepreneurAvatar: null, campaignCoverImageUrl: null,
        stories: [{ id: `story-${id}`, title: `Historia ${id}`, content: 'Contenido de la historia',
          createdAt: '2026-11-29T12:00:00Z', attachments: [] }],
      })),
    } }));
    await page.goto('/explore');
    const avatar = page.locator('#story-avatar-a');
    await expect(avatar).toBeVisible();
    await avatar.click();
    await expect(page.locator('#story-viewer-overlay h3')).toHaveText('Historia a');
    await expect(avatar.locator(':scope > div').first()).toHaveCSS('background-image', 'none');
    await page.locator('#story-next-campaign').click();
    await expect(page.locator('#story-viewer-overlay h3')).toHaveText('Historia b');
    await page.locator('#story-viewer-close').click();
    await avatar.click();
    await expect(page.locator('#story-viewer-overlay h3')).toHaveText('Historia a');
    await page.locator('#story-viewer-close').click();
    await expect(avatar.locator(':scope > div').first()).toHaveCSS('background-image', 'none');
    if (mode === 'invalid') {
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cf_story_seen')!))).toEqual({
        a: '2026-11-29T12:00:00Z', b: '2026-11-29T12:00:00Z',
      });
    }
    expect(errors).toEqual([]);
  });
}
