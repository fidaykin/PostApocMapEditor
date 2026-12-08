import { test, expect, Page } from '@playwright/test';
import { openEditor, FakeGitHub } from './helpers';

// Content Manager / Pick Sprite list server folders through the Contents API. The listing carried no Authorization header,
// so it used the 60 requests an hour of the IP address and answered 403 for everybody on the network once spent,
// even with a valid access link (PAT) open.

function watchListings(page: Page) {
  const seen: { url: string; auth: string | undefined }[] = [];
  page.on('request', r => {
    if (r.method() === 'GET' && r.url().includes('api.github.com') && r.url().includes('/contents/packages/postapoc/sprites/'))
      seen.push({ url: r.url(), auth: r.headers()['authorization'] });
  });
  return seen;
}

test('with an access link the folder listing is authenticated (5000 an hour instead of the IP\'s 60)', async ({ page }) => {
  const seen = watchListings(page);
  await openEditor(page, { gh: new FakeGitHub(), pat: true });
  seen.length = 0;
  await page.evaluate(() => GitHubSync.listSpriteFiles('actions'));
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.every(s => /^Bearer .+/.test(s.auth || ''))).toBe(true);
});

test('without an access link the listing stays anonymous (no header is invented)', async ({ page }) => {
  const seen = watchListings(page);
  await openEditor(page, { gh: new FakeGitHub() });
  seen.length = 0;
  await page.evaluate(() => GitHubSync.listSpriteFiles('actions'));
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.every(s => !s.auth)).toBe(true);
});
