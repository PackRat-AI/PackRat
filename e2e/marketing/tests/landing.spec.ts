import { expect, type Page, test } from '@playwright/test';

const SECTION_LINKS = [
  { label: 'Features', id: 'features' },
  { label: 'How It Works', id: 'how-it-works' },
  { label: 'Integrations', id: 'integrations' },
  { label: 'Testimonials', id: 'testimonials' },
  { label: 'FAQ', id: 'faq' },
] as const;

const SUBPAGES = [
  '/about',
  '/blog',
  '/pricing',
  '/mcp',
  '/privacy-policy',
  '/terms-of-service',
  '/account-deletion',
  '/support',
] as const;

const RUN_EXTERNAL_LINK_CHECKS = process.env.RUN_EXTERNAL_LINK_CHECKS === '1';

function trackPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

async function expectSectionInViewport(page: Page, sectionId: string) {
  await expect
    .poll(
      async () =>
        page.evaluate((id) => {
          const el = document.getElementById(id);
          if (!el) return false;
          const rect = el.getBoundingClientRect();
          return rect.top < window.innerHeight && rect.bottom > 0;
        }, sectionId),
      { timeout: 15_000, message: `Expected #${sectionId} to intersect the viewport` },
    )
    .toBe(true);
}

test.describe('Landing marketing flows (#3143)', () => {
  test('H1: homepage loads with hero, nav, sections, store links, and zero runtime errors', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(200);

    await expect(page).toHaveTitle('PackRat');

    const heroHeading = page.locator('h1').first();
    await expect(heroHeading).toBeVisible();
    await expect(heroHeading).toContainText('Stop overpacking.');

    const header = page.locator('header');
    for (const { label } of SECTION_LINKS) {
      await expect(header.getByRole('link', { name: label })).toBeVisible();
    }
    await expect(header.getByRole('link', { name: 'Guides' })).toBeVisible();
    await expect(header.getByRole('link', { name: 'Download Free' })).toBeVisible();

    for (const { id } of [...SECTION_LINKS, { id: 'download' }]) {
      await expect(page.locator(`#${id}`)).toBeAttached();
    }

    const downloadSection = page.locator('#download');
    await expect(
      downloadSection.locator('a[href*="apps.apple.com"][href*="id6499243187"]'),
    ).toBeVisible();
    await expect(
      downloadSection.locator('a[href*="play.google.com"][href*="com.packratai.mobile"]'),
    ).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('H2: homepage section nav and Download Free scroll to sections and update URL hash', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);
    await page.goto('/', { waitUntil: 'load' });

    const header = page.locator('header');
    for (const { label, id } of SECTION_LINKS) {
      await header.getByRole('link', { name: label }).click();
      await expect(page).toHaveURL(new RegExp(`/#${id}$`));
      await expectSectionInViewport(page, id);
    }

    await header.getByRole('link', { name: 'Download Free' }).click();
    await expect(page).toHaveURL(/\/#download$/);
    await expectSectionInViewport(page, 'download');

    // Direct hash navigation on load
    await page.goto('/#faq', { waitUntil: 'load' });
    await expectSectionInViewport(page, 'faq');
    await page.goto('/#download', { waitUntil: 'load' });
    await expectSectionInViewport(page, 'download');

    expect(errors).toEqual([]);
  });

  for (const route of SUBPAGES) {
    test(`H3: marketing subpage ${route} loads with distinct h1`, async ({ page }) => {
      const errors = trackPageErrors(page);

      const response = await page.goto(route, { waitUntil: 'domcontentloaded' });
      expect(response?.status(), `Expected HTTP 200 for ${route}`).toBe(200);

      const h1 = page.locator('h1').first();
      await expect(h1, `Expected visible h1 on ${route}`).toBeVisible();
      const text = (await h1.textContent())?.trim() ?? '';
      expect(text.length, `Expected non-empty h1 on ${route}`).toBeGreaterThan(0);
      expect(text, `Expected ${route} h1 to differ from homepage h1`).not.toContain(
        'Stop overpacking.',
      );

      expect(errors).toEqual([]);
    });
  }

  test('H3: header logo on subpage returns to /', async ({ page }) => {
    const errors = trackPageErrors(page);

    await page.goto('/pricing', { waitUntil: 'load' });
    await page.locator('header a[href="/"]').first().click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('h1').first()).toContainText('Stop overpacking.');

    expect(errors).toEqual([]);
  });

  test('H4 + R3 (#3140): subpage header/footer section links and Download Free navigate to /#section', async ({
    page,
  }) => {
    const errors = trackPageErrors(page);

    // Header section links + Download Free from /pricing
    await page.goto('/pricing', { waitUntil: 'load' });
    await page.locator('header').getByRole('link', { name: 'Features' }).click();
    await expect(page).toHaveURL(/\/#features$/);
    await expectSectionInViewport(page, 'features');

    await page.goto('/blog', { waitUntil: 'load' });
    await page.locator('header').getByRole('link', { name: 'How It Works' }).click();
    await expect(page).toHaveURL(/\/#how-it-works$/);
    await expectSectionInViewport(page, 'how-it-works');

    await page.goto('/about', { waitUntil: 'load' });
    await page.locator('header').getByRole('link', { name: 'Download Free' }).click();
    await expect(page).toHaveURL(/\/#download$/);
    await expectSectionInViewport(page, 'download');

    // Footer section links from subpage
    await page.goto('/pricing', { waitUntil: 'load' });
    await page.locator('footer').getByRole('link', { name: 'Integrations' }).click();
    await expect(page).toHaveURL(/\/#integrations$/);
    await expectSectionInViewport(page, 'integrations');

    expect(errors).toEqual([]);
  });

  test('H6: landing footer internal links resolve and guides link targets guides.packratai.com', async ({
    page,
    request,
    baseURL,
  }) => {
    await page.goto('/', { waitUntil: 'load' });
    const footer = page.locator('footer');

    await expect(footer.locator('a[href*="guides.packratai.com"]')).toBeVisible();

    const hrefs = await footer
      .locator('a[href]')
      .evaluateAll((els) =>
        els.map((el) => el.getAttribute('href')).filter((v): v is string => Boolean(v)),
      );

    const internalRoutes = new Set<string>();
    for (const href of hrefs) {
      if (href.startsWith('/')) {
        internalRoutes.add(href.split('#')[0] || '/');
      }
    }

    expect(internalRoutes.size).toBeGreaterThan(0);
    for (const route of internalRoutes) {
      const res = await request.get(`${baseURL}${route}`);
      expect(res.status(), `Expected footer route ${route} to return 200`).toBe(200);
    }

    if (RUN_EXTERNAL_LINK_CHECKS) {
      const externalUrls = hrefs.filter((h) => h.startsWith('https://'));
      for (const url of externalUrls) {
        const res = await request.get(url, { failOnStatusCode: false });
        expect(res.status(), `Expected external footer URL ${url} not to 404`).not.toBe(404);
      }
    }
  });

  test('H7 + R2 (#3139) + R4 (#3141): metadata, single PackRat title, and icon/manifest assets return 200', async ({
    page,
    request,
    baseURL,
  }) => {
    const routesToCheck = ['/', ...SUBPAGES];

    for (const route of routesToCheck) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });

      const title = await page.title();
      expect(title.length, `Expected non-empty title on ${route}`).toBeGreaterThan(0);
      const packratMatches = title.match(/PackRat/g) ?? [];
      expect(
        packratMatches.length,
        `Expected "PackRat" at most once in title on ${route}, got "${title}"`,
      ).toBeLessThanOrEqual(1);

      const description = await page.locator('meta[name="description"]').getAttribute('content');
      expect(
        description?.length ?? 0,
        `Expected non-empty description on ${route}`,
      ).toBeGreaterThan(0);

      const ogTitle = await page.locator('meta[property="og:title"]').getAttribute('content');
      expect(ogTitle?.length ?? 0, `Expected non-empty og:title on ${route}`).toBeGreaterThan(0);

      const ogImage = await page.locator('meta[property="og:image"]').getAttribute('content');
      expect(ogImage ?? '', `Expected https og:image on ${route}`).toContain('https://');
    }

    // Verify all declared head icon/manifest links return 200 on /
    await page.goto('/', { waitUntil: 'load' });
    const headAssetHrefs = await page
      .locator(
        'head link[rel="icon"], head link[rel="shortcut icon"], head link[rel="apple-touch-icon"], head link[rel="manifest"]',
      )
      .evaluateAll((els) =>
        els.map((el) => el.getAttribute('href')).filter((v): v is string => Boolean(v)),
      );

    expect(headAssetHrefs.length).toBeGreaterThanOrEqual(3);
    for (const href of headAssetHrefs) {
      const target = href.startsWith('http') ? href : `${baseURL}${href}`;
      const res = await request.get(target);
      expect(res.status(), `Expected head asset ${href} to return 200`).toBe(200);
    }
  });

  // Tracked by #3138: app.packratai.com currently has a TLS hostname mismatch and
  // /login, /sign-up, /signup, /auth return 404 pending product decision on web auth entry.
  test.fixme('H8 + R1 (#3138): app.packratai.com TLS and auth entry routes (/login, /sign-up, /signup, /auth) resolve without 404', async ({
    request,
  }) => {
    const authRoutes = ['/login', '/sign-up', '/signup', '/auth'];
    for (const route of authRoutes) {
      const res = await request.get(`https://app.packratai.com${route}`, {
        failOnStatusCode: false,
      });
      expect(res.status(), `Expected https://app.packratai.com${route} to return 200`).toBe(200);
    }
  });
});
