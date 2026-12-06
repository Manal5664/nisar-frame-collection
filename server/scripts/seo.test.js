import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRobotsTxt, buildSitemapXml, renderSeoDocument } from '../src/seo.js';
import {
  CATEGORY_SEO,
  CATEGORY_PRESETS,
  CONTACT_SEO,
  HOMEPAGE_SEO,
  LANDING_PAGE_SEO,
  PRODUCT_SEO,
} from '../../frontend/src/seo-content.js';

test('renders route-specific metadata and crawlable fallback content safely', () => {
  const source = '<html><head><title>Old</title><meta name="description" content="Old"><meta name="robots" content="noindex"><link rel="canonical" href="https://example.test/"></head><body><div id="root"></div></body></html>';
  const output = renderSeoDocument(source, {
    title: 'Walnut <Frame>',
    description: 'A "handcrafted" frame',
    canonical: 'https://nisarframecollection.com/product/walnut-frame',
    publicUrl: 'https://nisarframecollection.com/product/walnut-frame',
    image: 'https://nisarframecollection.com/frame.webp',
    type: 'product',
    robots: 'index, follow',
    fallbackHtml: '<main><h1>Walnut &lt;Frame&gt;</h1></main>',
    structuredData: { '@type': 'Product', name: '</script><script>alert(1)</script>' },
  });

  assert.match(output, /<title>Walnut &lt;Frame&gt;<\/title>/);
  assert.match(output, /name="robots" content="index, follow"/);
  assert.match(output, /rel="canonical" href="https:\/\/nisarframecollection\.com\/product\/walnut-frame"/);
  assert.match(output, /property="og:type" content="product"/);
  assert.match(output, /<div id="root"><main><h1>Walnut &lt;Frame&gt;<\/h1><\/main><\/div>/);
  assert.match(output, /\\u003c\/script>/);
  assert.doesNotMatch(output, /<script>alert\(1\)<\/script>/);
});

test('embeds safely escaped bootstrap data alongside the server-rendered page', () => {
  const output = renderSeoDocument(
    '<html><head><title>Old</title></head><body><div id="root"></div></body></html>',
    {
      title: 'Home',
      description: 'Home page',
      publicUrl: 'https://example.test/',
      image: 'https://example.test/hero.webp',
      robots: 'index, follow',
      fallbackHtml: '<main class="app-shell"><h1>Designed storefront</h1></main>',
      bootstrapData: { text: '</script><script>alert(1)</script>' },
    },
  );
  assert.match(output, /<div id="root"><main class="app-shell"><h1>Designed storefront<\/h1><\/main><\/div>/);
  assert.match(output, /id="nfc-bootstrap-data" type="application\/json">\{"text":"\\u003c\/script>\\u003cscript>alert\(1\)\\u003c\/script>"\}<\/script>/);
  assert.doesNotMatch(output, /<script>alert\(1\)<\/script>/);
});

test('robots policy distinguishes crawlable and disabled indexing', () => {
  assert.match(buildRobotsTxt({ siteOrigin: 'https://nisarframecollection.com', indexingEnabled: true }), /Allow: \/\nDisallow: \/api\//);
  assert.match(buildRobotsTxt({ siteOrigin: 'https://nisarframecollection.com', indexingEnabled: true }), /Sitemap: https:\/\/nisarframecollection\.com\/sitemap\.xml/);
  assert.equal(buildRobotsTxt({ siteOrigin: 'https://nisarframecollection.com', indexingEnabled: false }), 'User-agent: *\nDisallow: /\n');
});

test('sitemap emits encoded public category and product URLs and valid lastmod values', () => {
  const xml = buildSitemapXml({
    siteOrigin: 'https://nisarframecollection.com',
    indexingEnabled: true,
    categories: [{ slug: 'wall frames', updatedAt: new Date('2026-01-02T03:04:05.000Z') }],
    products: [{ slug: 'walnut-frame', updatedAt: '2026-02-03T04:05:06.000Z' }],
  });

  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /https:\/\/nisarframecollection\.com\/category\/wall%20frames/);
  assert.match(xml, /https:\/\/nisarframecollection\.com\/product\/walnut-frame/);
  assert.match(xml, /https:\/\/nisarframecollection\.com\/contact/);
  assert.match(xml, /<lastmod>2026-02-03T04:05:06\.000Z<\/lastmod>/);
  assert.match(buildSitemapXml({ siteOrigin: 'https://nisarframecollection.com', categories: [], products: [], indexingEnabled: false }), /<urlset[^>]*><\/urlset>$/);
});

test('SEO copy covers existing categories, suggested categories and all sixteen products', () => {
  assert.equal(Object.keys(CATEGORY_SEO).length, 11);
  assert.equal(CATEGORY_PRESETS.length, 5);
  assert.equal(Object.keys(PRODUCT_SEO).length, 16);
  assert.equal(LANDING_PAGE_SEO.frames.title.includes('Picture Frames'), true);
  assert.equal(LANDING_PAGE_SEO.mirrors.title.includes('Mirrors'), true);
  assert.equal(LANDING_PAGE_SEO.clocks.title.includes('Wall Clocks'), true);
  assert.match(LANDING_PAGE_SEO.clocks.description, /fancy wall clocks in Pakistan/);
  assert.match(LANDING_PAGE_SEO.clocks.description, /decorative wall clocks in Karachi/);
  assert.match(LANDING_PAGE_SEO.clocks.description, /luxury wall clocks/);
  assert.match(LANDING_PAGE_SEO.clocks.description, /modern wall clocks/);
  assert.deepEqual(
    CATEGORY_PRESETS.filter((preset) => ['wall-clocks', 'decorative-wall-clocks', 'luxury-wall-clocks'].includes(preset.slug)).map((preset) => preset.name),
    ['Wall Clocks', 'Decorative Wall Clocks', 'Luxury Wall Clocks'],
  );
  assert.match(HOMEPAGE_SEO.description, /Islamic calligraphy frames/);
  assert.match(HOMEPAGE_SEO.description, /wall clocks/);
  assert.match(HOMEPAGE_SEO.description, /Karachi, Pakistan/);

  const pages = [HOMEPAGE_SEO, CONTACT_SEO, ...Object.values(LANDING_PAGE_SEO),
    ...Object.values(CATEGORY_SEO), ...Object.values(PRODUCT_SEO)];
  for (const page of pages) {
    assert.ok(page.title.length <= 70, `Title is too long: ${page.title}`);
    assert.ok(page.description.length <= 160, `Description is too long: ${page.description}`);
    assert.ok(page.title.trim() && page.description.trim());
  }
});
