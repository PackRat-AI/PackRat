import { expect, type Page, test } from '@playwright/test';

const RUN_EXTERNAL_LINK_CHECKS = process.env.RUN_EXTERNAL_LINK_CHECKS === '1';

function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

test.describe('Guides marketing flows (#3143)', () => {
  test('H5: guides home loads, article navigation works, Yosemite guide loads, and search/category filter narrows list', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(200);

    const title = await page.title();
    expect(title.length).toBeGreaterThan(0);

    const heroHeading = page.locator('h1').first();
    await expect(heroHeading).toBeVisible();

    const guideLinks = page.locator('#guides a[href^="/guide/"]');
    await expect(guideLinks.first()).toBeVisible();
    const initialCount = await guideLinks.count();
    expect(initialCount).toBeGreaterThan(0);

    // Click first guide card -> opens /guide/<slug>
    const firstHref = await guideLinks.first().getAttribute('href');
    expect(firstHref ?? '').toContain('/guide/');
    await guideLinks.first().click();
    await expect(page).toHaveURL(/\/guide\/.+/);
    await expect(page.locator('h1').first()).toBeVisible();

    // Direct navigation to known Yosemite guide
    const yosemiteRes = await page.goto('/guide/best-hikes-in-yosemite-national-park', {
      waitUntil: 'domcontentloaded',
    });
    expect(yosemiteRes?.status()).toBe(200);
    await expect(page.locator('h1').first()).toBeVisible();
    const articleText = (await page.locator('article, main').first().textContent()) ?? '';
    expect(articleText.trim().length).toBeGreaterThan(100);

    // Search narrows guide list
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('header button[aria-label="Search"]').click();
    const searchInput = page.locator('input[placeholder="Search guides..."]');
    await expect(searchInput).toBeVisible();
    await searchInput.fill('Yosemite');
    await searchInput.press('Enter');

    await expect(page).toHaveURL(/\/\?search=Yosemite/);
    await expect(page.locator('#guides h2')).toContainText('Search Results for "Yosemite"');
    await expect(guideLinks.first()).toBeVisible();
    const searchedCount = await guideLinks.count();
    expect(searchedCount).toBeGreaterThan(0);
    expect(searchedCount).toBeLessThan(initialCount);

    // Category filter narrows guide list
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const categoryBadge = page
      .locator('#guides')
      .getByText(/^gear$/i)
      .first();
    await expect(categoryBadge).toBeVisible();
    await categoryBadge.click();
    await expect(page).toHaveURL(/\/\?category=gear/);
    await expect(guideLinks.first()).toBeVisible();
    const categoryCount = await guideLinks.count();
    expect(categoryCount).toBeGreaterThan(0);
    expect(categoryCount).toBeLessThan(initialCount);

    expect(errors).toEqual([]);
  });

  test('H6 + R5 (#3142): guides footer links point to active PackRat accounts and internal links return 200', async ({
    page,
    request,
    baseURL,
  }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const footer = page.locator('footer');

    const hrefs = await footer
      .locator('a[href]')
      .evaluateAll((els) =>
        els.map((el) => el.getAttribute('href')).filter((v): v is string => Boolean(v)),
      );

    for (const href of hrefs) {
      expect(href, 'Guides footer must not link to dead packratguides handles').not.toContain(
        'github.com/packratguides',
      );
      expect(href, 'Guides footer must not link to dead packratguides Twitter').not.toContain(
        'twitter.com/packratguides',
      );
    }

    await expect(footer.locator('a[href="https://github.com/PackRat-AI/PackRat"]')).toBeVisible();
    await expect(footer.locator('a[href="https://x.com/packratai"]')).toBeVisible();

    const internalRoutes = new Set<string>();
    for (const href of hrefs) {
      if (href.startsWith('/')) {
        internalRoutes.add(href.split('#')[0] || '/');
      }
    }
    for (const route of internalRoutes) {
      const res = await request.get(`${baseURL}${route}`);
      expect(res.status(), `Expected guides footer route ${route} to return 200`).toBe(200);
    }

    if (RUN_EXTERNAL_LINK_CHECKS) {
      const externalUrls = hrefs.filter((h) => h.startsWith('https://'));
      for (const url of externalUrls) {
        const res = await request.get(url, { failOnStatusCode: false });
        expect(res.status(), `Expected external guides footer URL ${url} not to 404`).not.toBe(404);
      }
    }
  });

  test('H7 + R2 (#3139): guides metadata and head icon assets return 200', async ({
    page,
    request,
    baseURL,
  }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const title = await page.title();
    expect(title.length).toBeGreaterThan(0);

    const description = await page.locator('meta[name="description"]').getAttribute('content');
    expect(description?.length ?? 0).toBeGreaterThan(0);

    const ogImage = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect(ogImage ?? '').toContain('https://');

    const headAssetHrefs = await page
      .locator(
        'head link[rel="icon"], head link[rel="shortcut icon"], head link[rel="apple-touch-icon"]',
      )
      .evaluateAll((els) =>
        els.map((el) => el.getAttribute('href')).filter((v): v is string => Boolean(v)),
      );

    expect(headAssetHrefs.length).toBeGreaterThanOrEqual(3);
    for (const href of headAssetHrefs) {
      const target = href.startsWith('http') ? href : `${baseURL}${href}`;
      const res = await request.get(target);
      expect(res.status(), `Expected guides head asset ${href} to return 200`).toBe(200);
    }
  });
});
