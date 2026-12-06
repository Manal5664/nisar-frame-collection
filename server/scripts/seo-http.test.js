import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

Object.assign(process.env, {
  NODE_ENV: 'production',
  JWT_SECRET: 'seo-http-test-only-secret-not-used-for-authentication',
  MONGO_URI: 'mongodb://127.0.0.1:1/nisars_frame',
  MEDIA_DIRECTORY: path.join(os.tmpdir(), 'nisars-frame-seo-http-test-media'),
  WEB_ORIGIN: 'https://nisarframecollection.com',
  SEARCH_INDEXING_ENABLED: 'true',
  SMTP_HOST: 'smtp.example.invalid',
  SMTP_USER: 'seo-test@example.invalid',
  SMTP_PASSWORD: 'seo-test-only',
  SMTP_FROM: 'seo-test@example.invalid',
  SMTP_PORT: '587',
  SMTP_SECURE: 'false',
});

const [{ default: app }, { Category, Product, StoreSettings }] = await Promise.all([
  import('../src/app.js'),
  import('../src/models.js'),
]);

function queryResult(value) {
  return {
    populate() { return this; },
    select() { return this; },
    sort() { return this; },
    limit() { return this; },
    lean: async () => value,
  };
}

test('Express serves crawlable, route-specific SEO and correct routing statuses', async () => {
  const products = [
    {
      name: 'Walnut Gallery Frame',
      slug: 'walnut-gallery-frame',
      sku: 'SEO-FRAME-001',
      seoTitle: 'Walnut Gallery Frame | Nisar’s Frame Collection',
      seoDescription: 'Hand-finished walnut frame for a gallery wall.',
      shortDescription: 'A warm walnut gallery frame.',
      regularPrice: 4200,
      salePrice: 3900,
      stock: 4,
      images: [{ url: '/media/products/walnut.webp', altText: 'Walnut gallery frame', isPrimary: true }],
      category: { _id: 'category-id', name: 'Wall Frames', slug: 'wall-frames' },
      updatedAt: new Date('2026-03-04T00:00:00.000Z'),
    },
    {
      name: 'Arch Brass Mirror',
      slug: 'arch-brass-mirror',
      sku: 'SEO-MIRROR-002',
      seoTitle: 'Arch Brass Mirror | Nisar’s Frame Collection',
      seoDescription: 'An arched brass-finish mirror.',
      shortDescription: 'A sculptural arch mirror.',
      regularPrice: 8200,
      salePrice: null,
      stock: 2,
      images: [{ url: '/media/products/arch.webp', altText: 'Arched brass mirror', isPrimary: true }],
      category: { _id: 'category-id', name: 'Wall Frames', slug: 'wall-frames' },
      updatedAt: new Date('2026-03-05T00:00:00.000Z'),
    },
    {
      name: 'Royal Walnut Gallery Wall Frame',
      slug: 'royal-walnut-gallery-wall-frame',
      sku: 'SEO-FRAME-003',
      seoTitle: 'Original catalog title',
      seoDescription: 'Original catalog description.',
      shortDescription: 'Solid walnut frame with archival matboard.',
      regularPrice: 4800,
      salePrice: 4200,
      stock: 5,
      images: [],
      category: { _id: 'category-id', name: 'Wall Frames', slug: 'wall-frames' },
      updatedAt: new Date('2026-03-06T00:00:00.000Z'),
    },
    {
      name: 'Modern Brass Wall Clock',
      slug: 'modern-brass-wall-clock',
      sku: 'SEO-CLOCK-004',
      productType: 'CLOCK',
      seoTitle: 'Modern Brass Wall Clock | Pakistan',
      seoDescription: 'A modern brass wall clock with a quiet sweep movement.',
      shortDescription: 'A refined brass wall clock.',
      regularPrice: 12500,
      salePrice: null,
      stock: 3,
      images: [{ url: '/media/products/modern-clock.webp', altText: 'Modern brass wall clock', isPrimary: true }],
      category: { _id: 'clock-category-id', name: 'Wall Clocks', slug: 'wall-clocks' },
      updatedAt: new Date('2026-03-07T00:00:00.000Z'),
    },
  ];
  const categories = [
    { _id: 'category-id', name: 'Wall Frames', slug: 'wall-frames', description: 'Frames for the home.', isActive: true, updatedAt: new Date('2026-03-01T00:00:00.000Z') },
    { _id: 'empty-category-id', name: 'Fancy Wall Clocks', slug: 'fancy-wall-clocks', description: 'Clock category awaiting inventory.', isActive: true, updatedAt: new Date('2026-03-02T00:00:00.000Z') },
    { _id: 'clock-category-id', name: 'Wall Clocks', slug: 'wall-clocks', description: 'Modern clocks for the home.', isActive: true, updatedAt: new Date('2026-03-03T00:00:00.000Z') },
  ];
  const settings = { storeName: "Nisar's Frame Collection", tagline: 'Frame Your Moments.', whatsapp: '+923012581283' };
  const originals = {
    productFind: Product.find,
    productDistinct: Product.distinct,
    productFindOne: Product.findOne,
    categoryFind: Category.find,
    categoryFindOne: Category.findOne,
    settingsFindOne: StoreSettings.findOne,
  };
  Product.find = (filter = {}) => queryResult(products.filter((product) =>
    (!filter.category || String(product.category?._id) === String(filter.category))
    && (!filter.productType || product.productType === filter.productType),
  ));
  Product.distinct = async () => [...new Set(products.map((product) => product.category?._id).filter(Boolean))];
  Product.findOne = ({ slug }) => queryResult(products.find((product) => product.slug === slug) || null);
  Category.find = (filter = {}) => queryResult(categories.filter((category) =>
    (!filter.isActive || category.isActive === filter.isActive)
    && (!filter._id?.$in || filter._id.$in.some((id) => String(id) === String(category._id))),
  ));
  Category.findOne = ({ slug }) => queryResult(categories.find((category) => category.slug === slug) || null);
  StoreSettings.findOne = () => queryResult(settings);

  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    const first = await fetch(`${base}/product/walnut-gallery-frame`, { headers: { Accept: 'text/html' } });
    const firstHtml = await first.text();
    assert.equal(first.status, 200);
    assert.match(firstHtml, /<title>Walnut Gallery Frame \| Nisar’s Frame Collection<\/title>/);
    assert.match(firstHtml, /name="description" content="Hand-finished walnut frame for a gallery wall\."/);
    assert.match(firstHtml, /rel="canonical" href="https:\/\/nisarframecollection\.com\/product\/walnut-gallery-frame"/);
    assert.match(firstHtml, /property="og:type" content="product"/);
    assert.match(firstHtml, /<h1>Walnut Gallery Frame<\/h1>/);
    assert.match(firstHtml, /name="robots" content="index, follow"/);
    const structuredData = firstHtml.match(/<script id="seo-structured-data" type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(structuredData);
    assert.equal(JSON.parse(structuredData[1]).name, 'Walnut Gallery Frame');

    const second = await fetch(`${base}/product/arch-brass-mirror`, { headers: { Accept: 'text/html' } });
    const secondHtml = await second.text();
    assert.equal(second.status, 200);
    assert.match(secondHtml, /<title>Arch Brass Mirror \| Nisar’s Frame Collection<\/title>/);
    assert.doesNotMatch(secondHtml, /Walnut Gallery Frame/);

    const optimizedProduct = await fetch(`${base}/product/royal-walnut-gallery-wall-frame`, { headers: { Accept: 'text/html' } });
    const optimizedProductHtml = await optimizedProduct.text();
    assert.match(optimizedProductHtml, /<title>Royal Walnut Gallery Wall Frame \| Pakistan<\/title>/);
    assert.match(optimizedProductHtml, /name="description" content="Shop the Royal Walnut gallery wall frame in Pakistan, made with solid walnut and an archival ivory matboard\."/);
    assert.match(optimizedProductHtml, /"name":"Royal Walnut Gallery Wall Frame"/);

    const homepage = await fetch(`${base}/`, { headers: { Accept: 'text/html' } });
    const homepageHtml = await homepage.text();
    assert.match(homepageHtml, /<title>Frames, Mirrors &amp; Wall Clocks in Pakistan \| Nisar&#39;s Frame Collection<\/title>/);
    assert.match(homepageHtml, /name="description" content="Explore picture and Islamic calligraphy frames, decorative mirrors, and fancy or decorative wall clocks in Karachi, Pakistan\. Ask about custom framing\."/);
    assert.match(homepageHtml, /<div id="root"><div class="app-shell">/);
    assert.match(homepageHtml, /class="site-header"/);
    assert.match(homepageHtml, /href="\/clocks">Clocks<\/a>/);
    assert.match(homepageHtml, /class="editorial-hero"/);
    assert.match(homepageHtml, /class="category-grid"/);
    assert.match(homepageHtml, /class="[^"]*\bfeatured-wrap\b/);
    assert.match(homepageHtml, /class="homepage-product-links"/);
    assert.doesNotMatch(homepageHtml, /class="seo-fallback"/);
    assert.match(homepageHtml, /<link[^>]+rel="stylesheet"/);
    assert.match(homepageHtml, /src="\/assets\/[^"]+\.js"/);
    assert.match(homepageHtml, /Islamic calligraphy frames/);
    assert.match(homepageHtml, /wall clocks/);
    const bootstrapData = homepageHtml.match(/<script id="nfc-bootstrap-data" type="application\/json">([\s\S]*?)<\/script>/);
    assert.ok(bootstrapData, 'Homepage should include the data needed to render without a loading placeholder.');
    const homepageData = JSON.parse(bootstrapData[1]);
    assert.equal(homepageData.settings.storeName, settings.storeName);
    assert.ok(homepageData.home.categories.length);
    assert.ok(homepageData.home.seoProducts.length);
    assert.match(homepageHtml, /href="\/product\/walnut-gallery-frame"/);

    const frames = await fetch(`${base}/frames`, { headers: { Accept: 'text/html' } });
    assert.match(await frames.text(), /name="description" content="Shop wall, photo, certificate and gallery frames from Nisar&#39;s Frame Collection in Pakistan\. Ask about custom-size framing\."/);
    const mirrors = await fetch(`${base}/mirrors`, { headers: { Accept: 'text/html' } });
    assert.match(await mirrors.text(), /<title>Decorative Mirrors in Pakistan \| Nisar&#39;s Frame Collection<\/title>/);
    const clocks = await fetch(`${base}/clocks`, { headers: { Accept: 'text/html' } });
    const clocksHtml = await clocks.text();
    assert.equal(clocks.status, 200);
    assert.match(clocksHtml, /<title>Wall Clocks in Pakistan \| Nisar&#39;s Frame Collection<\/title>/);
    assert.match(clocksHtml, /name="description" content="Shop fancy wall clocks in Pakistan, decorative wall clocks in Karachi, luxury wall clocks and modern wall clocks for every home\."/);
    assert.match(clocksHtml, /rel="canonical" href="https:\/\/nisarframecollection\.com\/clocks"/);
    assert.match(clocksHtml, /\/product\/modern-brass-wall-clock/);
    assert.doesNotMatch(clocksHtml, /\/product\/walnut-gallery-frame/);
    const filteredClocks = await fetch(`${base}/clocks?category=wall-clocks`, { headers: { Accept: 'text/html' } });
    const filteredClocksHtml = await filteredClocks.text();
    assert.equal(filteredClocks.status, 200);
    assert.match(filteredClocks.headers.get('x-robots-tag'), /noindex, nofollow/);
    assert.doesNotMatch(filteredClocksHtml, /rel="canonical"/);

    const clockCategory = await fetch(`${base}/category/wall-clocks`, { headers: { Accept: 'text/html' } });
    const clockCategoryHtml = await clockCategory.text();
    assert.equal(clockCategory.status, 200);
    assert.match(clockCategoryHtml, /<title>Wall Clocks in Pakistan \| Nisar&#39;s Frame Collection<\/title>/);
    assert.match(clockCategoryHtml, /rel="canonical" href="https:\/\/nisarframecollection\.com\/category\/wall-clocks"/);
    assert.match(clockCategoryHtml, /Modern Brass Wall Clock/);

    const category = await fetch(`${base}/category/wall-frames`, { headers: { Accept: 'text/html' } });
    assert.equal(category.status, 200);
    const categoryHtml = await category.text();
    assert.match(categoryHtml, /<title>Wall Frames in Pakistan \| Nisar&#39;s Frame Collection<\/title>/);
    assert.match(categoryHtml, /<h1>Wall Frames<\/h1>/);

    const emptyCategory = await fetch(`${base}/category/fancy-wall-clocks`, { headers: { Accept: 'text/html' } });
    assert.equal(emptyCategory.status, 404);
    assert.match(emptyCategory.headers.get('x-robots-tag'), /noindex, nofollow/);
    assert.doesNotMatch(await emptyCategory.text(), /<title>Fancy Wall Clocks in Pakistan/);

    const publicCategories = await fetch(`${base}/api/categories`);
    const publicCategoryData = await publicCategories.json();
    assert.deepEqual(publicCategoryData.categories.map((item) => item.slug), ['wall-frames', 'wall-clocks']);

    const contact = await fetch(`${base}/contact`, { headers: { Accept: 'text/html' } });
    const contactHtml = await contact.text();
    assert.match(contactHtml, /<title>Custom Picture Framing in Karachi \| Nisar&#39;s Frame Collection<\/title>/);
    assert.match(contactHtml, /custom-size picture framing or mirror dimensions/);
    assert.match(contactHtml, /href="https:\/\/wa\.me\/923012581283/);

    const robots = await fetch(`${base}/robots.txt`);
    assert.equal(robots.status, 200);
    assert.match(await robots.text(), /Sitemap: https:\/\/nisarframecollection\.com\/sitemap\.xml/);

    const sitemap = await fetch(`${base}/sitemap.xml`);
    const sitemapXml = await sitemap.text();
    assert.equal(sitemap.status, 200);
    assert.match(sitemapXml, /https:\/\/nisarframecollection\.com\/clocks/);
    assert.match(sitemapXml, /\/product\/walnut-gallery-frame/);
    assert.match(sitemapXml, /\/product\/modern-brass-wall-clock/);
    assert.match(sitemapXml, /\/category\/wall-frames/);
    assert.match(sitemapXml, /\/category\/wall-clocks/);
    assert.doesNotMatch(sitemapXml, /\/category\/fancy-wall-clocks/);
    assert.match(sitemapXml, /https:\/\/nisarframecollection\.com\/contact/);

    const admin = await fetch(`${base}/admin/login`, { headers: { Accept: 'text/html' } });
    assert.equal(admin.status, 200);
    assert.match(await admin.text(), /name="robots" content="noindex, nofollow"/);

    const missingProduct = await fetch(`${base}/product/not-a-real-product`, { headers: { Accept: 'text/html' } });
    assert.equal(missingProduct.status, 404);
    const unknown = await fetch(`${base}/not-a-real-route`, { headers: { Accept: 'text/html' } });
    assert.equal(unknown.status, 404);
    const unknownApi = await fetch(`${base}/api/not-a-real-endpoint`);
    assert.equal(unknownApi.status, 404);
    assert.match(unknownApi.headers.get('content-type'), /application\/json/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    Product.find = originals.productFind;
    Product.distinct = originals.productDistinct;
    Product.findOne = originals.productFindOne;
    Category.find = originals.categoryFind;
    Category.findOne = originals.categoryFindOne;
    StoreSettings.findOne = originals.settingsFindOne;
  }
});
