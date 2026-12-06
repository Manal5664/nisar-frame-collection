import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test, { after, before } from 'node:test';
import mongoose from 'mongoose';
import { chromium } from 'playwright';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const suffix = crypto.randomBytes(5).toString('hex');
const mediaDirectory = path.join(projectRoot, 'server', '.data', `browser-test-${suffix}`);
const origin = 'https://nisarframecollection.com';
let memory;
let app;
let connectDatabase;
let disconnectDatabase;
let Category;
let Product;
let apiServer;
let vite;
let browser;
let browserBase;
const productIds = [];
const categoryIds = [];
let adminUserId;
let frameCategory;
let mirrorCategory;
let clockCategory;
let adminEmail;
const adminPassword = 'Browser-regression-admin-Password-473!';

const makeProduct = async ({ name, category, type, price = 25000, stock = 4, shape = 'round', size = '16 x 20 inches', fullDescription = '', keywords = [], isFeatured = false }) => {
  const product = await Product.create({
    name,
    slug: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${suffix}`,
    sku: `E2E-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    productType: type,
    category,
    regularPrice: price,
    stock,
    shape,
    size,
    fullDescription,
    keywords,
    isFeatured,
    isActive: true,
  });
  productIds.push(product._id);
  return product;
};

const makeRawProduct = async ({ name, category, type, price = 25000 }) => {
  const _id = new mongoose.Types.ObjectId();
  const product = {
    _id,
    name,
    slug: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${suffix}`,
    sku: `E2E-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    category,
    regularPrice: price,
    salePrice: null,
    stock: 4,
    shape: 'round',
    size: '16 x 20 inches',
    shortDescription: '',
    fullDescription: '',
    keywords: [],
    material: '',
    color: '',
    isActive: true,
    isFeatured: false,
    isBestSeller: false,
    isNewArrival: false,
    images: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  if (type !== 'MISSING') product.productType = type;
  await Product.collection.insertOne(product);
  productIds.push(_id);
  return product;
};

before(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'production',
    JWT_SECRET: 'browser-regression-secret-with-more-than-thirty-two-characters',
    WEB_ORIGIN: origin,
    MEDIA_DIRECTORY: mediaDirectory,
    TRUST_PROXY_HOPS: '0',
    SEARCH_INDEXING_ENABLED: 'true',
  });
  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ launchTimeout: 60000 }] });
  process.env.MONGO_URI = memory.getUri(`nisars_frame_browser_${suffix}`);
  const [appModule, dbModule, modelModule, viteModule, securityModule] = await Promise.all([
    import('../src/app.js'),
    import('../src/db.js'),
    import('../src/models.js'),
    import('vite'),
    import('../src/security.js'),
  ]);
  app = appModule.default;
  connectDatabase = dbModule.connectDatabase;
  disconnectDatabase = dbModule.disconnectDatabase;
  ({ Category, Product } = modelModule);
  const { User } = modelModule;
  adminEmail = `catalog-admin-${suffix}@example.test`;
  await connectDatabase({ startEmbedded: false });
  const admin = await User.create({
    email: adminEmail,
    username: adminEmail,
    passwordHash: await securityModule.hashPassword(adminPassword),
    role: 'admin',
  });
  adminUserId = admin._id;

  frameCategory = await Category.create({ name: 'Wall Frames', slug: 'wall-frames' });
  mirrorCategory = await Category.create({ name: 'Wall Mirrors', slug: 'wall-mirrors' });
  clockCategory = await Category.create({ name: 'Wall Clocks', slug: 'wall-clocks' });
  categoryIds.push(frameCategory._id, mirrorCategory._id, clockCategory._id);
  await makeProduct({
    name: `99 Allah names ${suffix}`,
    category: frameCategory._id,
    type: 'FRAME',
    fullDescription: 'Calligraphy and Islamic home decor artwork.',
    keywords: ['Allah', 'Islamic art', 'calligraphy'],
    isFeatured: true,
  });
  await makeProduct({ name: `Legacy Untyped Frame ${suffix}`, category: frameCategory._id, type: undefined, price: 18000 });
  await makeProduct({ name: `Incorrectly Typed Wall Frame ${suffix}`, category: frameCategory._id, type: 'MIRROR', price: 21000 });
  for (const [label, type] of [
    ['missing', 'MISSING'], ['null', null], ['empty', ''], ['lowercase', 'frame'],
    ['noncanonical alias', 'Wall Frames'], ['unknown value', 'spectacles'], ['category conflict', 'MIRROR'],
  ]) {
    await makeRawProduct({ name: `Taxonomy ${label} ${suffix}`, category: frameCategory._id, type });
  }
  for (let index = 0; index < 13; index += 1) {
    await makeProduct({
      name: `Pagination Frame ${index + 1} ${suffix}`,
      category: frameCategory._id,
      type: 'FRAME',
      price: 30000 + index,
      stock: index === 12 ? 0 : 4,
      shape: index % 2 ? 'square' : 'round',
      size: index % 2 ? '12 x 16 inches' : '16 x 20 inches',
    });
  }
  await makeProduct({ name: `E2E Mirror ${suffix}`, category: mirrorCategory._id, type: 'MIRROR', price: 19000 });
  await makeProduct({ name: `E2E Clock ${suffix}`, category: clockCategory._id, type: 'CLOCK', price: 12000 });

  apiServer = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    apiServer.once('listening', resolve);
    apiServer.once('error', reject);
  });
  const apiOrigin = `http://127.0.0.1:${apiServer.address().port}`;
  vite = await viteModule.createServer({
    configFile: path.join(projectRoot, 'vite.config.js'),
    server: {
      host: '127.0.0.1',
      port: 0,
      strictPort: false,
      proxy: { '/api': apiOrigin, '/media': apiOrigin, '/legacy-static': apiOrigin },
    },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  await vite.listen();
  const address = vite.httpServer.address();
  browserBase = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  if (browser) await browser.close();
  if (vite) await vite.close();
  if (apiServer) await new Promise((resolve) => apiServer.close(resolve));
  if (Product && productIds.length) await Product.deleteMany({ _id: { $in: productIds } });
  if (Category && categoryIds.length) await Category.deleteMany({ _id: { $in: categoryIds } });
  if (adminUserId) {
    const { User } = await import('../src/models.js');
    await User.deleteOne({ _id: adminUserId });
  }
  if (disconnectDatabase) await disconnectDatabase();
  if (memory) await memory.stop();
});

test('browser search matches varied case and phrase queries on Frames and category routes', async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  for (const term of ['allah', 'ALLAH', '99', '99 Allah names']) {
    await page.goto(`${browserBase}/frames?type=FRAME&q=${encodeURIComponent(term)}`, { timeout: 10000 });
    await page.getByRole('link', { name: new RegExp(`99 Allah names ${suffix}`, 'i') }).waitFor();
    assert.match(page.url(), new RegExp(`q=${encodeURIComponent(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  }
  await page.goto(`${browserBase}/category/wall-frames?q=allah`);
  await page.getByRole('link', { name: new RegExp(`99 Allah names ${suffix}`, 'i') }).waitFor();
  await page.goto(`${browserBase}/category/wall-frames?q=legacy`);
  await page.getByRole('link', { name: new RegExp(`Legacy Untyped Frame ${suffix}`) }).waitFor();
  await page.goto(`${browserBase}/category/wall-frames?q=incorrectly`);
  await page.getByRole('link', { name: new RegExp(`Incorrectly Typed Wall Frame ${suffix}`) }).waitFor();
  await page.close();
});

test('legacy missing, null, empty, lowercase, noncanonical, unknown and conflicting types remain in the mapped category', async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const expected = [
    'missing', 'null', 'empty', 'lowercase', 'noncanonical alias', 'unknown value', 'category conflict',
  ];
  await page.goto(`${browserBase}/frames?type=FRAME&q=Taxonomy`);
  for (const label of expected) {
    await page.getByRole('link', { name: new RegExp(`Taxonomy ${label} ${suffix}`, 'i') }).waitFor();
  }
  await page.goto(`${browserBase}/category/wall-frames?q=Taxonomy`);
  for (const label of expected) {
    await page.getByRole('link', { name: new RegExp(`Taxonomy ${label} ${suffix}`, 'i') }).waitFor();
  }
  await page.goto(`${browserBase}/mirrors?type=MIRROR&q=Taxonomy`);
  await page.getByText('0 pieces in the collection').waitFor();
  await page.close();
});

test('browser type pages, combined filters, URL state, individual removal, Clear All, sorting and pagination work', async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(`${browserBase}/frames?type=FRAME&q=99`);
  await page.getByRole('link', { name: new RegExp(`99 Allah names ${suffix}`, 'i') }).waitFor();
  await page.goto(`${browserBase}/frames?type=FRAME&q=incorrectly`);
  await page.getByRole('link', { name: new RegExp(`Incorrectly Typed Wall Frame ${suffix}`) }).waitFor();
  await page.goto(`${browserBase}/mirrors?type=MIRROR`);
  await page.getByRole('link', { name: new RegExp(`E2E Mirror ${suffix}`) }).waitFor();
  assert.equal(await page.getByRole('link', { name: new RegExp(`Incorrectly Typed Wall Frame ${suffix}`) }).count(), 0);
  await page.goto(`${browserBase}/clocks?type=CLOCK`);
  await page.getByRole('link', { name: new RegExp(`E2E Clock ${suffix}`) }).waitFor();
  await page.goto(`${browserBase}/shop`);
  await page.getByRole('link', { name: new RegExp(`E2E Mirror ${suffix}`) }).waitFor();
  await page.getByRole('link', { name: new RegExp(`E2E Clock ${suffix}`) }).waitFor();

  await page.goto(`${browserBase}/shop?category=${frameCategory.slug}&q=Allah&shape=round&size=16%20x%2020&minPrice=24000&maxPrice=26000&inStock=true`);
  await page.getByRole('link', { name: new RegExp(`99 Allah names ${suffix}`, 'i') }).waitFor();
  await page.waitForFunction((slug) => new URL(location.href).searchParams.get('category') === slug
    && new URL(location.href).searchParams.get('q') === 'Allah'
    && new URL(location.href).searchParams.get('shape') === 'round'
    && new URL(location.href).searchParams.get('size') === '16 x 20'
    && new URL(location.href).searchParams.get('minPrice') === '24000'
    && new URL(location.href).searchParams.get('maxPrice') === '26000'
    && new URL(location.href).searchParams.get('inStock') === 'true', frameCategory.slug);
  await page.getByRole('button', { name: /Remove Search: Allah/ }).click();
  await page.waitForFunction(() => !new URL(location.href).searchParams.has('q'));
  assert.equal(await page.getByRole('button', { name: /Remove Search:/ }).count(), 0);
  await page.getByRole('button', { name: 'Clear all' }).click();
  await page.waitForFunction(() => new URL(location.href).search === '');

  await page.goto(`${browserBase}/category/wall-frames`);
  await page.getByText('Page 1 of 2').waitFor();
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('priceLow');
  await page.getByRole('button', { name: 'Next →' }).click();
  await page.getByText('Page 2 of 2').waitFor();
  await page.close();
});

test('every combination of the eight public search and filter facets keeps the matching fixture', async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const facets = [
    ['q', '99'],
    ['type', 'FRAME'],
    ['category', frameCategory.slug],
    ['shape', 'round'],
    ['size', '16 x 20'],
    ['minPrice', '24000'],
    ['maxPrice', '26000'],
    ['inStock', 'true'],
  ];
  for (let mask = 0; mask < (1 << facets.length); mask += 1) {
    const params = new URLSearchParams();
    for (let index = 0; index < facets.length; index += 1) {
      if (mask & (1 << index)) params.set(...facets[index]);
    }
    await page.goto(`${browserBase}/shop${params.size ? `?${params}` : ''}`, { timeout: 10000 });
    try {
      await page.getByRole('link', { name: new RegExp(`99 Allah names ${suffix}`, 'i') }).waitFor();
    } catch {
      throw new Error(`Filter combination ${mask} (${params}) did not return the fixture. Page text: ${(await page.locator('body').innerText()).slice(0, 800)}`);
    }
  }
  await page.close();
});

test('admin product API create and edit reject category/type conflicts and accept consistent mappings', async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const loginResponse = await page.request.post(`${browserBase}/api/auth/login`, {
    data: { email: adminEmail, password: adminPassword },
    headers: { Origin: origin, 'X-Requested-With': 'XMLHttpRequest' },
  });
  assert.equal(loginResponse.status(), 200, await loginResponse.text());
  const createdName = `Admin Created Frame ${suffix}`;
  const headers = { Origin: origin, 'X-Requested-With': 'XMLHttpRequest' };
  const conflictCreate = await page.request.post(`${browserBase}/api/admin/products`, {
    headers,
    data: { name: createdName, category: String(frameCategory._id), productType: 'MIRROR', regularPrice: 25000 },
  });
  assert.equal(conflictCreate.status(), 400, await conflictCreate.text());
  assert.equal(await Product.countDocuments({ name: createdName }), 0);

  const validCreate = await page.request.post(`${browserBase}/api/admin/products`, {
    headers,
    data: { name: createdName, category: String(frameCategory._id), productType: 'frame', regularPrice: 25000 },
  });
  assert.equal(validCreate.status(), 201);
  const created = (await validCreate.json()).product;
  assert.ok(created);
  productIds.push(new mongoose.Types.ObjectId(created.id));
  assert.equal(created.productType, 'FRAME');
  assert.equal(created.category.id, String(frameCategory._id));
  await page.goto(`${browserBase}/category/${frameCategory.slug}?q=${encodeURIComponent(createdName)}`);
  await page.getByRole('link', { name: createdName }).waitFor();
  await page.goto(`${browserBase}/category/${mirrorCategory.slug}?q=${encodeURIComponent(createdName)}`);
  await page.getByText('0 pieces in the collection').waitFor();

  const conflictEdit = await page.request.patch(`${browserBase}/api/admin/products/${created.id}`, {
    headers,
    data: { productType: 'MIRROR' },
  });
  assert.equal(conflictEdit.status(), 400, await conflictEdit.text());
  const unchanged = await Product.findById(created.id).lean();
  assert.equal(unchanged.productType, 'FRAME');
  assert.equal(String(unchanged.category), String(frameCategory._id));

  const validEdit = await page.request.patch(`${browserBase}/api/admin/products/${created.id}`, {
    headers,
    data: { productType: 'Wall Frames' },
  });
  assert.equal(validEdit.status(), 200);
  assert.equal((await Product.findById(created.id).lean()).productType, 'FRAME');
  await page.close();
});
