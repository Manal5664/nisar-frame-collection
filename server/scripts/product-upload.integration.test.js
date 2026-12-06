import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { promisify } from 'node:util';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { normalizeCategoryFilterParams } from '../../frontend/src/shop-filter-params.js';

const mediaDirectory = path.join(os.tmpdir(), `nisars-frame-upload-test-${crypto.randomUUID()}`);
const execFileAsync = promisify(execFile);
const testSuffix = crypto.randomBytes(5).toString('hex');
const webOrigin = 'https://nisarframecollection.com';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS7sAAAAASUVORK5CYII=',
  'base64',
);

Object.assign(process.env, {
  NODE_ENV: 'production',
  JWT_SECRET: 'product-upload-integration-test-secret-only',
  WEB_ORIGIN: webOrigin,
  MEDIA_DIRECTORY: mediaDirectory,
  TRUST_PROXY_HOPS: '1',
  SEARCH_INDEXING_ENABLED: 'true',
  SMTP_HOST: 'smtp.example.invalid',
  SMTP_USER: 'product-upload-test@example.invalid',
  SMTP_PASSWORD: 'integration-test-only',
  SMTP_FROM: 'product-upload-test@example.invalid',
  SMTP_PORT: '587',
  SMTP_SECURE: 'false',
});

let memory;
let app;
let connectDatabase;
let disconnectDatabase;
let Category;
let Order;
let Product;
let User;
let hashPassword;
let server;
let baseUrl;
let adminCookie;
let customerCookie;
let category;
let noImageProduct;
let optionalProduct;
let uploadedProduct;
let legacyImagePath;
let historicalOrder;
let journeyCustomer;
let journeyOrder;
const catalogRegressionProductIds = [];
const catalogRegressionCategoryIds = [];

async function request(pathname, { method = 'GET', body, cookie = adminCookie, headers = {} } = {}) {
  const requestHeaders = {
    'X-Requested-With': 'XMLHttpRequest',
    Origin: webOrigin,
    ...headers,
  };
  if (cookie) requestHeaders.Cookie = cookie;
  if (body !== undefined && !(body instanceof FormData)) {
    requestHeaders['Content-Type'] = 'application/json';
  }
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    response,
    text,
    payload: text ? JSON.parse(text) : null,
  };
}

function makeProductForm({ name, sku, categoryId, regularPrice = '2500', stock = '4', productType = 'FRAME' }) {
  const form = new FormData();
  const fields = {
    name,
    slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    sku,
    productType,
    category: categoryId,
    shortDescription: 'Integration test product',
    fullDescription: 'A complete product form submitted with multipart FormData.',
    regularPrice,
    salePrice: '',
    material: 'Test walnut',
    color: 'Natural',
    size: '16 x 20 inches',
    shape: 'rectangle',
    width: '16 inches',
    height: '20 inches',
    depth: '2 inches',
    photoSize: '8 x 10 inches',
    frameWidth: '2 inches',
    orientation: 'both',
    diameter: '',
    mountingInfo: 'Wall mounted',
    careInstructions: 'Wipe clean',
    stock,
    lowStockThreshold: '2',
    isFeatured: 'false',
    isBestSeller: 'false',
    isNewArrival: 'true',
    isActive: 'true',
    seoTitle: '',
    seoDescription: '',
  };
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return form;
}

function appendImage(form, filename = 'integration.png', contents = png, mimeType = 'image/png') {
  form.append('images', new Blob([contents], { type: mimeType }), filename);
}

async function startFakeSmtp() {
  let message = '';
  let dataMode = false;
  let buffered = '';
  const smtp = net.createServer((socket) => {
    socket.write('220 localhost regression SMTP\r\n');
    socket.on('data', (chunk) => {
      buffered += chunk.toString('utf8');
      let end;
      while ((end = buffered.indexOf('\r\n')) !== -1) {
        const line = buffered.slice(0, end);
        buffered = buffered.slice(end + 2);
        if (dataMode) {
          if (line === '.') {
            dataMode = false;
            socket.write('250 message accepted\r\n');
          } else {
            message += `${line}\r\n`;
          }
        } else if (/^(EHLO|HELO)\b/i.test(line)) {
          socket.write('250-localhost\r\n250 AUTH PLAIN LOGIN\r\n');
        } else if (/^AUTH\b/i.test(line)) {
          socket.write('235 authenticated\r\n');
        } else if (/^DATA\b/i.test(line)) {
          dataMode = true;
          socket.write('354 send message\r\n');
        } else if (/^QUIT\b/i.test(line)) {
          socket.write('221 closing connection\r\n');
          socket.end();
        } else {
          socket.write('250 ok\r\n');
        }
      }
    });
  });
  await new Promise((resolve, reject) => {
    smtp.once('error', reject);
    smtp.listen(0, '127.0.0.1', resolve);
  });
  return { server: smtp, port: smtp.address().port, getMessage: () => message };
}

before(async () => {
  memory = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    instanceOpts: [{ launchTimeout: 60000 }],
  });
  process.env.MONGO_URI = memory.getUri('nisars_frame_product_upload_test');

  const [appModule, dbModule, modelsModule, securityModule, configModule] = await Promise.all([
    import('../src/app.js'),
    import('../src/db.js'),
    import('../src/models.js'),
    import('../src/security.js'),
    import('../src/config.js'),
  ]);
  app = appModule.default;
  connectDatabase = dbModule.connectDatabase;
  disconnectDatabase = dbModule.disconnectDatabase;
  ({ Category, Order, Product, User } = modelsModule);
  hashPassword = securityModule.hashPassword;

  await fs.mkdir(mediaDirectory, { recursive: true });
  await connectDatabase({ startEmbedded: false });
  category = await Category.create({
    name: `Upload Test Category ${testSuffix}`,
    slug: `upload-test-category-${testSuffix}`,
  });
  await User.create({
    email: `upload-admin-${testSuffix}@example.invalid`,
    passwordHash: await hashPassword('integration-test-password'),
    firstName: 'Upload',
    lastName: 'Test',
    role: 'admin',
  });
  await User.create({
    email: `upload-customer-${testSuffix}@example.invalid`,
    passwordHash: await hashPassword('integration-test-password'),
    firstName: 'Upload',
    lastName: 'Customer',
    role: 'customer',
  });

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const login = await request('/api/auth/login', {
    method: 'POST',
    body: {
      email: `upload-admin-${testSuffix}@example.invalid`,
      password: 'integration-test-password',
    },
    cookie: undefined,
  });
  assert.equal(login.response.status, 200, login.text);
  const adminSetCookie = login.response.headers.get('set-cookie') || '';
  adminCookie = adminSetCookie.split(';', 1)[0];
  assert.ok(adminCookie, 'Admin login must issue a session cookie.');
  assert.match(adminSetCookie, /; Path=\//i);
  assert.match(adminSetCookie, /; HttpOnly/i);
  assert.match(adminSetCookie, /; Secure/i);
  assert.match(adminSetCookie, /; SameSite=Strict/i);
  const customerLogin = await request('/api/auth/login', {
    method: 'POST',
    body: {
      email: `upload-customer-${testSuffix}@example.invalid`,
      password: 'integration-test-password',
    },
    cookie: null,
  });
  assert.equal(customerLogin.response.status, 200, customerLogin.text);
  customerCookie = customerLogin.response.headers.get('set-cookie')?.split(';', 1)[0];
  assert.ok(customerCookie, 'Customer login must issue a session cookie.');
  assert.equal(app.get('trust proxy'), 1, 'Production defaults to exactly one trusted proxy hop.');
  assert.equal(configModule.config.legacyMediaDirectory, mediaDirectory);
  assert.equal(configModule.config.uploadsDirectory, path.join(mediaDirectory, 'mern-uploads'));
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (journeyOrder) {
    const remainingOrder = await Order.findById(journeyOrder._id);
    if (remainingOrder && remainingOrder.status !== 'CANCELLED') {
      for (const item of remainingOrder.items) {
        if (item.product) await Product.updateOne({ _id: item.product }, { $inc: { stock: item.quantity } });
      }
    }
    await Order.deleteOne({ _id: journeyOrder._id });
  }
  if (journeyCustomer) await User.deleteOne({ _id: journeyCustomer._id });
  if (catalogRegressionProductIds.length) await Product.deleteMany({ _id: { $in: catalogRegressionProductIds } });
  if (catalogRegressionCategoryIds.length) await Category.deleteMany({ _id: { $in: catalogRegressionCategoryIds } });
  if (disconnectDatabase) await disconnectDatabase();
  if (memory) await memory.stop();
  await fs.rm(mediaDirectory, { recursive: true, force: true });
});

test('only administrators can access product management', async () => {
  const anonymous = await request('/api/admin/products', { cookie: null });
  assert.equal(anonymous.response.status, 401, anonymous.text);
  const customer = await request('/api/admin/products', { cookie: customerCookie });
  assert.equal(customer.response.status, 403, customer.text);
});

test('category listing clears stale type filters and includes typed and untyped products', async () => {
  const galleryCategory = await Category.create({
    name: 'Gallery Frame Sets',
    slug: 'gallery-frame-sets',
  });
  const curatedProduct = await Product.create({
    name: 'Curated 7-Piece Gallery Wall Set',
    slug: 'curated-7-piece-gallery-wall-set',
    sku: `CURATED-${testSuffix}`,
    productType: 'FRAME',
    category: galleryCategory._id,
    regularPrice: 18500,
    stock: 8,
    isActive: true,
    isFeatured: true,
  });
  const calligraphyProduct = await Product.create({
    name: 'Bakra skin islamic calligrapgy',
    slug: 'bakra-skin-islamic-calligrapgy',
    sku: `BAKRA-${testSuffix}`,
    category: galleryCategory._id,
    regularPrice: 14998,
    stock: 10,
    isActive: true,
  });

  const staleResponse = await request(
    '/api/products?type=FRAME&category=gallery-frame-sets&page=1&limit=12',
    { cookie: null },
  );
  assert.equal(staleResponse.response.status, 200, staleResponse.text);
  assert.equal(staleResponse.payload.total, 2);
  assert.deepEqual(
    new Set(staleResponse.payload.products.map((product) => product.name)),
    new Set([curatedProduct.name, calligraphyProduct.name]),
  );

  const normalizedFilter = normalizeCategoryFilterParams(
    new URLSearchParams('type=FRAME&category=gallery-frame-sets&page=2'),
    true,
  );
  const categoryResponse = await request(`/api/products?${normalizedFilter}&limit=12`, { cookie: null });
  assert.equal(categoryResponse.response.status, 200, categoryResponse.text);
  assert.equal(categoryResponse.payload.total, 2);
  assert.equal(categoryResponse.payload.page, 1);
  assert.equal(categoryResponse.payload.pages, 1);
  assert.deepEqual(
    new Set(categoryResponse.payload.products.map((product) => product.name)),
    new Set([curatedProduct.name, calligraphyProduct.name]),
  );
});

test('public product search and filters cover text fields, category mapping, and URL parameters', async () => {
  const frameCategory = await Category.create({ name: 'Wall Frames', slug: `wall-frames-${testSuffix}` });
  const mirrorCategory = await Category.create({ name: 'Decorative Mirrors', slug: `decorative-mirrors-${testSuffix}` });
  const clockCategory = await Category.create({ name: 'Wall Clocks', slug: `wall-clocks-${testSuffix}` });
  catalogRegressionCategoryIds.push(frameCategory._id, mirrorCategory._id, clockCategory._id);
  const calligraphyForm = makeProductForm({
    name: `Custom Calligraphy Regression ${testSuffix}`,
    sku: `CALLIGRAPHY-${testSuffix}`.toUpperCase(),
    categoryId: String(frameCategory._id),
    regularPrice: '5000',
    stock: '4',
    productType: '',
  });
  calligraphyForm.set('shortDescription', 'Handcrafted decorative artwork');
  calligraphyForm.set('fullDescription', 'Islamic calligraphy with Allah names in a walnut frame.');
  calligraphyForm.set('size', '16 x 20 inches');
  calligraphyForm.set('shape', 'round');
  calligraphyForm.set('salePrice', '2500');
  calligraphyForm.append('keywords', 'Allah');
  calligraphyForm.append('keywords', 'Islamic art');
  const created = await request('/api/admin/products', { method: 'POST', body: calligraphyForm });
  assert.equal(created.response.status, 201, created.text);
  assert.equal(created.payload.product.productType, 'FRAME', 'new products infer a type from their category');
  const productId = created.payload.product._id;
  catalogRegressionProductIds.push(productId);
  const aliasCreated = await request('/api/admin/products', {
    method: 'POST',
    body: {
      name: `Type Alias Regression ${testSuffix}`,
      category: String(frameCategory._id),
      regularPrice: 1100,
      productType: 'picture frames',
    },
  });
  assert.equal(aliasCreated.response.status, 201, aliasCreated.text);
  assert.equal(aliasCreated.payload.product.productType, 'FRAME');
  catalogRegressionProductIds.push(aliasCreated.payload.product._id);
  const conflictingCreate = await request('/api/admin/products', {
    method: 'POST',
    body: {
      name: `Type Conflict Regression ${testSuffix}`,
      category: String(frameCategory._id),
      regularPrice: 1100,
      productType: 'MIRROR',
    },
  });
  assert.equal(conflictingCreate.response.status, 400);
  const unknownTypeCreate = await request('/api/admin/products', {
    method: 'POST',
    body: {
      name: `Unknown Type Regression ${testSuffix}`,
      category: String(frameCategory._id),
      regularPrice: 1100,
      productType: 'NOT_A_PRODUCT_TYPE',
    },
  });
  assert.equal(unknownTypeCreate.response.status, 400);
  const secondFrame = await Product.create({
    name: 'Regression Pagination Frame', slug: `regression-pagination-${testSuffix}`,
    sku: `PAGE-${testSuffix}`, productType: 'FRAME', category: frameCategory._id,
    regularPrice: 9000, stock: 2, isActive: true,
  });
  catalogRegressionProductIds.push(secondFrame._id);

  const run = async (query) => {
    const result = await request(`/api/products?${query}`, { cookie: null });
    assert.equal(result.response.status, 200, result.text);
    return result.payload;
  };
  const foundByName = await run(new URLSearchParams('type=frame&q=regression').toString());
  assert.ok(foundByName.products.some((product) => product._id === productId), 'search is partial and case-insensitive');
  for (const term of ['allah', 'Islamic calligraphy', 'Islamic art', 'Wall Frames', 'walnut', 'Natural', '16 x 20', 'CALLIGRAPHY-']) {
    const matches = await run(new URLSearchParams({ type: 'FRAME', q: term }).toString());
    assert.ok(matches.products.some((product) => product._id === productId), `search matches ${term}`);
  }
  const combined = await run(new URLSearchParams({ type: 'FRAME', category: frameCategory.slug, q: 'ALLAH', shape: 'ROUND', size: '16 x 20', minPrice: '2400', maxPrice: '2600', inStock: 'true' }).toString());
  assert.equal(combined.total, 1, 'search, category, shape, size, price, and availability filters combine');
  assert.equal(combined.products[0]._id, productId);
  assert.equal((await run(new URLSearchParams({ type: 'MIRROR', q: 'regression' }).toString())).total, 0);
  assert.equal((await run(new URLSearchParams({ type: 'CLOCK', q: 'regression' }).toString())).total, 0);

  const categorySearch = await run(new URLSearchParams({ q: 'Decorative Mirrors' }).toString());
  assert.equal(categorySearch.total, 0, 'a category search only returns products belonging to matching categories');
  const matchingCategorySearch = await run(new URLSearchParams({ q: 'Wall Frames' }).toString());
  assert.ok(matchingCategorySearch.products.some((product) => product._id === productId));
  for (const term of ['allah', 'ALLAH', '99', '99 Allah names']) {
    const matchingName = await Product.create({
      name: `99 Allah names ${testSuffix}`,
      slug: `99-allah-names-${testSuffix}`,
      sku: `ALLAH-${testSuffix}`,
      productType: 'FRAME',
      category: frameCategory._id,
      regularPrice: 25000,
      stock: 4,
      isActive: true,
    });
    catalogRegressionProductIds.push(matchingName._id);
    const nameResults = await run(new URLSearchParams({ type: 'FRAME', q: term }).toString());
    assert.ok(nameResults.products.some((product) => product._id === String(matchingName._id)), `expected name search to match ${term}`);
    await Product.deleteOne({ _id: matchingName._id });
    catalogRegressionProductIds.pop();
  }
  const changedCategory = await request(`/api/admin/products/${productId}`, {
    method: 'PATCH',
    body: { category: String(mirrorCategory._id) },
  });
  assert.equal(changedCategory.response.status, 200, changedCategory.text);
  assert.equal(changedCategory.payload.product.productType, 'MIRROR', 'changing to another mapped category updates the inferred type');
  const rejectedTypeChange = await request(`/api/admin/products/${productId}`, {
    method: 'PATCH',
    body: { productType: 'FRAME' },
  });
  assert.equal(rejectedTypeChange.response.status, 400, rejectedTypeChange.text);
  const correctedCategory = await request(`/api/admin/products/${productId}`, {
    method: 'PATCH',
    body: { category: String(frameCategory._id), productType: null },
  });
  assert.equal(correctedCategory.response.status, 200, correctedCategory.text);
  assert.equal(correctedCategory.payload.product.productType, 'FRAME', 'null type is inferred from the selected category');
  const firstPage = await run(new URLSearchParams({ type: 'FRAME', category: frameCategory.slug, sort: 'priceLow', page: '1', limit: '1' }).toString());
  const secondPage = await run(new URLSearchParams({ type: 'FRAME', category: frameCategory.slug, sort: 'priceLow', page: '2', limit: '1' }).toString());
  assert.equal(firstPage.page, 1);
  assert.equal(secondPage.page, 2);
  assert.equal(firstPage.products.length, 1);
  assert.equal(secondPage.products.length, 1);
  assert.equal(firstPage.products[0].price, 1100, 'price sorting uses current prices');
  assert.equal(secondPage.products[0].price, 2500, 'price sorting uses sale price when active');
  assert.notEqual(firstPage.products[0]._id, secondPage.products[0]._id);
  const highestPriceFirst = await run(new URLSearchParams({ type: 'FRAME', category: frameCategory.slug, sort: 'priceHigh', limit: '2' }).toString());
  assert.equal(highestPriceFirst.products[0].price, 9000);

  const mirrors = await Product.create({ name: 'Regression Mirror', slug: `regression-mirror-${testSuffix}`, sku: `MIRROR-${testSuffix}`, productType: 'MIRROR', category: mirrorCategory._id, regularPrice: 1000, stock: 1 });
  const clocks = await Product.create({ name: 'Regression Clock', slug: `regression-clock-${testSuffix}`, sku: `CLOCK-${testSuffix}`, productType: 'CLOCK', category: clockCategory._id, regularPrice: 1000, stock: 1 });
  const conflictRecord = await Product.create({ name: 'Regression Incorrect Mapping', slug: `regression-incorrect-map-${testSuffix}`, sku: `BADMAP-${testSuffix}`, productType: 'FRAME', category: mirrorCategory._id, regularPrice: 1000, stock: 1 });
  catalogRegressionProductIds.push(mirrors._id, clocks._id, conflictRecord._id);
  assert.ok((await run('type=MIRROR')).products.some((product) => product._id === String(mirrors._id)));
  assert.ok((await run('type=MIRROR')).products.some((product) => product._id === String(conflictRecord._id)), 'mapped category is authoritative for existing conflict records');
  assert.ok(!(await run('type=FRAME')).products.some((product) => product._id === String(conflictRecord._id)));
  const productCountBeforeDiagnostic = await Product.countDocuments();
  const diagnostic = await execFileAsync(process.execPath, [path.join(process.cwd(), 'server/scripts/diagnose-product-catalog.js')], {
    env: { ...process.env, MONGO_URI: process.env.MONGO_URI },
    encoding: 'utf8',
  });
  const diagnosticReport = JSON.parse(diagnostic.stdout);
  assert.equal(diagnosticReport.readOnly, true);
  assert.equal(await Product.countDocuments(), productCountBeforeDiagnostic, 'diagnostic only reads product and category documents');
  assert.ok(diagnosticReport.findings.some((record) => record.name === conflictRecord.name
    && record.issues.some((issue) => issue.includes('productType/category conflict'))));
  assert.ok((await run('type=CLOCK')).products.some((product) => product._id === String(clocks._id)));
  assert.ok((await run('')).total >= 3, 'Shop All returns active products across types');
});

test('clock products can be created, listed, edited, imaged, added to all/category listings and archived', async () => {
  const categoryResult = await request('/api/admin/categories', {
    method: 'POST',
    body: {
      name: 'Wall Clocks',
      slug: 'wall-clocks',
      description: 'Modern and decorative wall clocks.',
      seoTitle: "Wall Clocks in Pakistan | Nisar's Frame Collection",
      seoDescription: 'Browse modern wall clocks in Pakistan.',
    },
  });
  assert.equal(categoryResult.response.status, 201, categoryResult.text);
  const clockCategory = categoryResult.payload.category;

  const clockForm = makeProductForm({
    name: `Modern Brass Wall Clock ${testSuffix}`,
    sku: `CLOCK-${testSuffix}`.toUpperCase(),
    categoryId: String(clockCategory._id),
    regularPrice: '13500',
    stock: '7',
    productType: 'CLOCK',
  });
  appendImage(clockForm, 'clock.png');
  const created = await request('/api/admin/products', { method: 'POST', body: clockForm });
  assert.equal(created.response.status, 201, created.text);
  const clock = created.payload.product;
  assert.equal(clock.productType, 'CLOCK');
  assert.equal(clock.category.slug, 'wall-clocks');
  assert.equal(clock.stock, 7);
  assert.equal(clock.images.length, 1);
  const imageResponse = await fetch(`${baseUrl}${clock.images[0].url}`);
  assert.equal(imageResponse.status, 200);
  assert.match(imageResponse.headers.get('content-type'), /^image\/png/);
  assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), png);

  const secondCreated = await request('/api/admin/products', {
    method: 'POST',
    body: {
      name: `Luxury Walnut Wall Clock ${testSuffix}`,
      slug: `luxury-walnut-wall-clock-${testSuffix}`,
      sku: `LUXCLK-${testSuffix}`.toUpperCase(),
      productType: 'CLOCK',
      category: String(clockCategory._id),
      regularPrice: 9000,
      stock: 0,
      isActive: true,
    },
  });
  assert.equal(secondCreated.response.status, 201, secondCreated.text);
  const secondClock = secondCreated.payload.product;
  assert.equal(secondClock.productType, 'CLOCK');

  const shopAll = await request('/api/products?limit=48', { cookie: null });
  assert.ok(shopAll.payload.products.some((product) => product.id === clock.id));
  assert.ok(shopAll.payload.products.some((product) => product.id === secondClock.id));
  const clocks = await request('/api/products?type=CLOCK&limit=48', { cookie: null });
  assert.ok(clocks.payload.total >= 2);
  assert.ok(clocks.payload.products.some((product) => product.id === clock.id));
  assert.ok(clocks.payload.products.some((product) => product.id === secondClock.id));
  const categoryListing = await request('/api/products?category=wall-clocks&type=CLOCK&limit=48', { cookie: null });
  assert.equal(categoryListing.payload.total, 2);
  assert.deepEqual(
    new Set(categoryListing.payload.products.map((product) => product.id)),
    new Set([clock.id, secondClock.id]),
  );

  const firstPage = await request('/api/products?type=CLOCK&category=wall-clocks&limit=1&page=1', { cookie: null });
  const secondPage = await request('/api/products?type=CLOCK&category=wall-clocks&limit=1&page=2', { cookie: null });
  assert.equal(firstPage.payload.total, 2);
  assert.equal(firstPage.payload.pages, 2);
  assert.equal(firstPage.payload.products.length, 1);
  assert.equal(secondPage.payload.products.length, 1);
  const searchedAndFiltered = await request(
    '/api/products?type=CLOCK&category=wall-clocks&q=Modern&minPrice=12000&maxPrice=14000&inStock=true&sort=priceLow',
    { cookie: null },
  );
  assert.equal(searchedAndFiltered.payload.total, 1);
  assert.equal(searchedAndFiltered.payload.products[0].id, clock.id);

  const detail = await request(`/api/products/${encodeURIComponent(clock.slug)}`, { cookie: null });
  assert.equal(detail.response.status, 200, detail.text);
  assert.equal(detail.payload.product.id, clock.id);
  assert.equal(detail.payload.product.images.length, 1);
  assert.equal(detail.payload.related[0].id, secondClock.id);

  const edited = await request(`/api/admin/products/${clock.id}`, {
    method: 'PATCH',
    body: {
      name: `${clock.name} Edited`,
      regularPrice: 13900,
      stock: 6,
    },
  });
  assert.equal(edited.response.status, 200, edited.text);
  assert.equal(edited.payload.product.productType, 'CLOCK');
  assert.equal(edited.payload.product.name, `${clock.name} Edited`);
  assert.equal(edited.payload.product.regularPrice, 13900);
  assert.equal(edited.payload.product.stock, 6);
  assert.equal(edited.payload.product.images.length, 1);

  const archived = await request(`/api/admin/products/${clock.id}`, { method: 'DELETE' });
  assert.equal(archived.response.status, 200, archived.text);
  assert.equal(archived.payload.product.isActive, false);
  const activeClockListing = await request('/api/products?type=CLOCK&category=wall-clocks', { cookie: null });
  assert.equal(activeClockListing.payload.total, 1);
  assert.ok(!activeClockListing.payload.products.some((product) => product.id === clock.id));
  const archivedAdminListing = await request(`/api/admin/products?q=${encodeURIComponent(clock.name)}&status=archived`);
  assert.ok(archivedAdminListing.payload.products.some((product) => product.id === clock.id));
});

test('admin creates a product with only name, category and selling price', async () => {
  const name = `No Image Product ${testSuffix}`;
  const result = await request('/api/admin/products', {
    method: 'POST',
    body: { name, category: String(category._id), regularPrice: 2500 },
  });
  assert.equal(result.response.status, 201, result.text);
  noImageProduct = result.payload.product;
  assert.equal(noImageProduct.name, name);
  assert.equal(noImageProduct.images.length, 0);
  assert.equal(noImageProduct.salePrice, null);
  assert.equal(noImageProduct.stock, 0);
  assert.equal(noImageProduct.productType, undefined);
  assert.match(noImageProduct.slug, /^no-image-product-/);
  assert.match(noImageProduct.sku, /^NFC-[0-9A-F]{10}$/);
  assert.equal(noImageProduct.seoTitle, `${name} | Nisar's Frame Collection`);
  assert.match(noImageProduct.seoDescription, new RegExp(name));

  const duplicateName = await request('/api/admin/products', {
    method: 'POST',
    body: { name, category: String(category._id), regularPrice: 2500 },
  });
  assert.equal(duplicateName.response.status, 201, duplicateName.text);
  assert.notEqual(duplicateName.payload.product.slug, noImageProduct.slug);
  assert.match(duplicateName.payload.product.slug, /-2$/);
  assert.notEqual(duplicateName.payload.product.sku, noImageProduct.sku);
});

test('admin creates products with optional schema fields and generated metadata', async () => {
  const name = `Optional Product ${testSuffix}`;
  const result = await request('/api/admin/products', {
    method: 'POST',
    body: {
      name,
      category: String(category._id),
      regularPrice: 5200,
      salePrice: 4700,
      productType: 'MIRROR',
      shortDescription: 'Hand-finished mirror for a hallway.',
      fullDescription: 'Optional longer product details.',
      material: 'Brass',
      color: 'Warm gold',
      stock: 5,
    },
  });
  assert.equal(result.response.status, 201, result.text);
  optionalProduct = result.payload.product;
  assert.equal(optionalProduct.regularPrice, 5200);
  assert.equal(optionalProduct.salePrice, 4700);
  assert.equal(optionalProduct.productType, 'MIRROR');
  assert.equal(optionalProduct.material, 'Brass');
  assert.equal(optionalProduct.stock, 5);
  assert.equal(optionalProduct.seoDescription, 'Hand-finished mirror for a hallway.');
  const zeroPrice = await request('/api/admin/products', {
    method: 'POST',
    body: {
      name: `Zero Sale Price ${testSuffix}`,
      category: String(category._id),
      regularPrice: 100,
      salePrice: 0,
    },
  });
  assert.equal(zeroPrice.response.status, 201, zeroPrice.text);
  assert.equal(zeroPrice.payload.product.price, 0);
});

test('invalid prices and unauthorized product writes are rejected', async () => {
  const invalidPrice = await request('/api/admin/products', {
    method: 'POST',
    body: { name: `Invalid Price ${testSuffix}`, category: String(category._id), regularPrice: -1 },
  });
  assert.equal(invalidPrice.response.status, 400, invalidPrice.text);
  assert.ok(invalidPrice.payload.error);
  const invalidDiscount = await request('/api/admin/products', {
    method: 'POST',
    body: {
      name: `Invalid Discount ${testSuffix}`,
      category: String(category._id),
      regularPrice: 100,
      salePrice: 100,
    },
  });
  assert.equal(invalidDiscount.response.status, 400, invalidDiscount.text);
  const forbidden = await request('/api/admin/products', {
    method: 'POST',
    cookie: customerCookie,
    body: { name: `Forbidden ${testSuffix}`, category: String(category._id), regularPrice: 100 },
  });
  assert.equal(forbidden.response.status, 403, forbidden.text);
});

test('admin creates products with images and generates persistent-media URLs', async () => {
  const form = makeProductForm({
    name: `Image Product ${testSuffix}`,
    sku: `IMG-${testSuffix}`.toUpperCase(),
    categoryId: String(category._id),
  });
  appendImage(form, 'first.png');
  appendImage(form, 'second.png');
  const result = await request('/api/admin/products', { method: 'POST', body: form });
  assert.equal(result.response.status, 201, result.text);
  uploadedProduct = result.payload.product;
  assert.equal(uploadedProduct.images.length, 2);
  assert.match(uploadedProduct.images[0].url, /^\/media\/mern-uploads\/[0-9a-f-]{36}\.png$/);
  assert.match(uploadedProduct.images[1].url, /^\/media\/mern-uploads\/[0-9a-f-]{36}\.png$/);
  assert.equal(uploadedProduct.images[0].isPrimary, true);
  assert.equal(uploadedProduct.images[1].isPrimary, false);
  for (const image of uploadedProduct.images) {
    await fs.access(path.join(mediaDirectory, 'mern-uploads', path.basename(image.url)));
  }
});

test('invalid image contents and excess image counts are rejected and cleaned up', async () => {
  const invalid = makeProductForm({
    name: `Invalid Image Product ${testSuffix}`,
    sku: `BADIMG-${testSuffix}`.toUpperCase(),
    categoryId: String(category._id),
  });
  appendImage(invalid, 'not-really-an-image.png', Buffer.from('not a PNG image'));
  const invalidResult = await request('/api/admin/products', { method: 'POST', body: invalid });
  assert.equal(invalidResult.response.status, 415, invalidResult.text);
  assert.match(invalidResult.payload.error, /not a valid JPEG, PNG, or WebP image/);
  const expectedExistingFiles = (await fs.readdir(path.join(mediaDirectory, 'mern-uploads'))).sort();
  assert.deepEqual((await fs.readdir(path.join(mediaDirectory, 'mern-uploads'))).sort(), expectedExistingFiles);

  const tooLarge = makeProductForm({
    name: `Oversized Image Product ${testSuffix}`,
    sku: `BIGIMG-${testSuffix}`.toUpperCase(),
    categoryId: String(category._id),
  });
  appendImage(tooLarge, 'oversized.png', Buffer.alloc(8 * 1024 * 1024 + 1));
  const tooLargeResult = await request('/api/admin/products', { method: 'POST', body: tooLarge });
  assert.equal(tooLargeResult.response.status, 413, tooLargeResult.text);
  assert.equal(tooLargeResult.payload.error, 'Each image must be 8 MB or smaller.');
  assert.deepEqual((await fs.readdir(path.join(mediaDirectory, 'mern-uploads'))).sort(), expectedExistingFiles);

  const tooMany = makeProductForm({
    name: `Excess Images Product ${testSuffix}`,
    sku: `MANYIMG-${testSuffix}`.toUpperCase(),
    categoryId: String(category._id),
  });
  for (let index = 0; index < 9; index += 1) appendImage(tooMany, `extra-${index}.png`);
  const tooManyResult = await request('/api/admin/products', { method: 'POST', body: tooMany });
  assert.equal(tooManyResult.response.status, 400, tooManyResult.text);
  assert.match(tooManyResult.payload.error, /up to 8 images/);
  assert.deepEqual((await fs.readdir(path.join(mediaDirectory, 'mern-uploads'))).sort(), expectedExistingFiles);

  const tooManyFields = makeProductForm({
    name: `Excess Fields Product ${testSuffix}`,
    sku: `MANYFLD-${testSuffix}`.toUpperCase(),
    categoryId: String(category._id),
  });
  for (let index = 0; index < 11; index += 1) tooManyFields.append(`extra-${index}`, 'extra');
  const fieldsResult = await request('/api/admin/products', { method: 'POST', body: tooManyFields });
  assert.equal(fieldsResult.response.status, 400, fieldsResult.text);
  assert.equal(fieldsResult.payload.error, 'The product form contains too many fields.');
});

test('partial product editing changes name and price without resubmitting images', async () => {
  const originalName = noImageProduct.name;
  const productsDirectory = path.join(mediaDirectory, 'products');
  await fs.mkdir(productsDirectory, { recursive: true });
  legacyImagePath = path.join(productsDirectory, 'existing-product.png');
  await fs.writeFile(legacyImagePath, png);

  const existing = await Product.findById(noImageProduct.id);
  existing.images.push({
    url: '/media/products/existing-product.png',
    altText: 'Existing product image',
    isPrimary: true,
    ordering: 0,
  });
  await existing.save();

  historicalOrder = await Order.create({
    orderNumber: `UPLOAD-TEST-${testSuffix}`,
    fullName: 'Historical Test Customer',
    phone: '+923001234567',
    email: 'historical-test@example.invalid',
    addressLine: '1 Test Street',
    city: 'Karachi',
    subtotal: noImageProduct.regularPrice,
    grandTotal: noImageProduct.regularPrice,
    items: [{
      product: noImageProduct.id,
      productName: noImageProduct.name,
      sku: noImageProduct.sku,
      unitPrice: noImageProduct.regularPrice,
      quantity: 1,
      lineTotal: noImageProduct.regularPrice,
      image: '/media/products/existing-product.png',
    }],
  });

  const result = await request(`/api/admin/products/${noImageProduct.id}`, {
    method: 'PATCH',
    body: { name: `${noImageProduct.name} Updated`, regularPrice: 3100 },
  });
  assert.equal(result.response.status, 200, result.text);
  noImageProduct = result.payload.product;
  assert.equal(noImageProduct.name, `${originalName} Updated`);
  assert.equal(result.payload.product.regularPrice, 3100);
  assert.equal(result.payload.product.images.length, 1);
  assert.equal(result.payload.product.images[0].url, '/media/products/existing-product.png');
  assert.equal(result.payload.product.images[0].isPrimary, true);
});

test('individual image additions and removals preserve stored files', async () => {
  const addImage = new FormData();
  appendImage(addImage, 'added-after-create.png');
  const added = await request(`/api/admin/products/${noImageProduct.id}`, { method: 'PATCH', body: addImage });
  assert.equal(added.response.status, 200, added.text);
  assert.equal(added.payload.product.images.length, 2);
  const addedImage = added.payload.product.images.find((image) => image.url.startsWith('/media/mern-uploads/'));
  assert.ok(addedImage);
  const storedPath = path.join(mediaDirectory, 'mern-uploads', path.basename(addedImage.url));
  const removed = await request(`/api/admin/products/${noImageProduct.id}/images/${addedImage._id}`, { method: 'DELETE' });
  assert.equal(removed.response.status, 200, removed.text);
  assert.equal(removed.payload.product.images.length, 1);
  await fs.access(storedPath);
});

test('Express serves newly uploaded images and persistent legacy product images', async () => {
  const newImage = await fetch(`${baseUrl}${uploadedProduct.images[0].url}`);
  assert.equal(newImage.status, 200);
  assert.match(newImage.headers.get('content-type'), /^image\/png/);
  assert.deepEqual(Buffer.from(await newImage.arrayBuffer()), png);

  const oldImage = await fetch(`${baseUrl}/media/products/existing-product.png`);
  assert.equal(oldImage.status, 200);
  assert.match(oldImage.headers.get('content-type'), /^image\/png/);
  assert.deepEqual(Buffer.from(await oldImage.arrayBuffer()), png);
});

test('generated product SEO is crawlable and product archiving preserves order and media history', async () => {
  const page = await fetch(`${baseUrl}/product/${noImageProduct.slug}`, { headers: { Accept: 'text/html' } });
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.match(html, new RegExp(`<h1>${noImageProduct.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</h1>`));
  assert.match(html, /rel="canonical" href="https:\/\/nisarframecollection\.com\/product\//);

  const archived = await request(`/api/admin/products/${noImageProduct.id}`, { method: 'DELETE' });
  assert.equal(archived.response.status, 200, archived.text);
  assert.equal(archived.payload.product.isActive, false);
  assert.equal(archived.payload.product.images.length, 1);
  const publicListing = await request('/api/products', { cookie: null });
  assert.equal(publicListing.response.status, 200);
  assert.ok(!publicListing.payload.products.some((product) => product.id === noImageProduct.id));
  const sitemap = await fetch(`${baseUrl}/sitemap.xml`);
  assert.equal(sitemap.status, 200);
  assert.doesNotMatch(await sitemap.text(), new RegExp(`/product/${noImageProduct.slug}</loc>`));
  const archivedDetail = await request(`/api/products/${noImageProduct.slug}`, { cookie: null });
  assert.equal(archivedDetail.response.status, 404);
  const retainedOrder = await Order.findById(historicalOrder._id).lean();
  assert.equal(retainedOrder.items[0].productName, `No Image Product ${testSuffix}`);
  assert.equal(String(retainedOrder.items[0].product), noImageProduct.id);
  const retainedImage = await fetch(`${baseUrl}/media/products/existing-product.png`);
  assert.equal(retainedImage.status, 200);
  assert.deepEqual(Buffer.from(await retainedImage.arrayBuffer()), png);
});

test('unknown image URLs return the JSON media 404', async () => {
  const result = await request('/media/products/not-present.png', { cookie: undefined });
  assert.equal(result.response.status, 404);
  assert.deepEqual(result.payload, { error: 'Media file not found.' });
});

test('customer registration, password reset email, one-use token and post-reset login work', async () => {
  const smtp = await startFakeSmtp();
  const savedSmtp = Object.fromEntries(
    ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM', 'SMTP_SECURE']
      .map((key) => [key, process.env[key]]),
  );
  const email = `password-reset-${testSuffix}@example.invalid`;
  const oldPassword = 'initial-regression-password';
  const newPassword = 'replacement-regression-password';
  const isolatedAuthHeaders = { 'X-Forwarded-For': '198.51.100.44' };
  let userId;
  Object.assign(process.env, {
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(smtp.port),
    SMTP_USER: 'regression-test',
    SMTP_PASSWORD: 'temporary-test-only',
    SMTP_FROM: 'regression@example.invalid',
    SMTP_SECURE: 'false',
  });
  try {
    const registration = await request('/api/auth/register', {
      method: 'POST', cookie: null, headers: isolatedAuthHeaders,
      body: { firstName: 'Reset', lastName: 'Regression', email, password: oldPassword },
    });
    assert.equal(registration.response.status, 201, registration.text);
    userId = registration.payload.user.id;
    assert.ok(registration.response.headers.get('set-cookie'));

    const requested = await request('/api/auth/password-reset/request', {
      method: 'POST', cookie: null, headers: isolatedAuthHeaders, body: { email },
    });
    assert.equal(requested.response.status, 200, requested.text);
    const decodedMessage = smtp.getMessage()
      .replace(/=\r?\n/g, '')
      .replace(/=([a-f\d]{2})/gi, (_, byte) => String.fromCharCode(Number.parseInt(byte, 16)));
    const resetUrl = decodedMessage.match(/https?:\/\/[^\s<]+/u)?.[0];
    assert.ok(resetUrl, 'SMTP should receive a password reset link.');
    const token = new URL(resetUrl).searchParams.get('token');
    assert.ok(token);
    assert.ok(!requested.text.includes(token), 'The API must not return the reset token.');
    const storedUser = await User.findById(userId).select('+passwordResetTokenHash');
    assert.ok(storedUser.passwordResetTokenHash);
    assert.notEqual(storedUser.passwordResetTokenHash, token);

    const completed = await request('/api/auth/password-reset/complete', {
      method: 'POST', cookie: null, headers: isolatedAuthHeaders, body: { token, password: newPassword },
    });
    assert.equal(completed.response.status, 200, completed.text);
    assert.equal(completed.payload.user.email, email);
    const oldLogin = await request('/api/auth/login', {
      method: 'POST', cookie: null, headers: isolatedAuthHeaders, body: { email, password: oldPassword },
    });
    assert.equal(oldLogin.response.status, 401);
    const newLogin = await request('/api/auth/login', {
      method: 'POST', cookie: null, headers: isolatedAuthHeaders, body: { email, password: newPassword },
    });
    assert.equal(newLogin.response.status, 200, newLogin.text);
    const replay = await request('/api/auth/password-reset/complete', {
      method: 'POST', cookie: null, headers: isolatedAuthHeaders, body: { token, password: newPassword },
    });
    assert.equal(replay.response.status, 400);
  } finally {
    if (userId) await User.deleteOne({ _id: userId });
    await new Promise((resolve) => smtp.server.close(resolve));
    for (const [key, value] of Object.entries(savedSmtp)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('authentication rate limiting keys clients correctly behind one trusted proxy hop', async () => {
  const statuses = [];
  for (let attempt = 0; attempt < 11; attempt += 1) {
    const result = await request('/api/auth/login', {
      method: 'POST',
      cookie: undefined,
      headers: { 'X-Forwarded-For': '203.0.113.21' },
      body: { email: 'unknown@example.invalid', password: 'wrong-password' },
    });
    statuses.push(result.response.status);
  }
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
  assert.equal(statuses[10], 429);
});

test('production-mode customer journey registers, signs in, edits profile, checks out, tracks, cancels and signs in again', async () => {
  const email = `journey-${testSuffix}@example.invalid`;
  const password = 'production-journey-test-password';
  const registration = await request('/api/auth/register', {
    method: 'POST',
    cookie: null,
    body: { firstName: 'Journey', lastName: 'Customer', email, password },
  });
  assert.equal(registration.response.status, 201, registration.text);
  assert.ok(registration.response.headers.get('set-cookie')?.includes('Secure'));
  assert.ok(registration.response.headers.get('set-cookie')?.includes('HttpOnly'));
  assert.ok(registration.response.headers.get('set-cookie')?.includes('SameSite=Strict'));
  journeyCustomer = await User.findById(registration.payload.user.id).select('+passwordHash');
  assert.ok(journeyCustomer);
  assert.match(journeyCustomer.passwordHash, /^\$2[aby]\$12\$/);

  const login = await request('/api/auth/login', {
    method: 'POST',
    cookie: null,
    body: { email, password },
  });
  assert.equal(login.response.status, 200, login.text);
  const sessionCookie = login.response.headers.get('set-cookie')?.split(';', 1)[0];
  assert.ok(sessionCookie);

  const profile = await request('/api/account/profile', { cookie: sessionCookie });
  assert.equal(profile.payload.user.email, email);
  const updated = await request('/api/account/profile', {
    method: 'PUT',
    cookie: sessionCookie,
    body: {
      firstName: 'Journey', lastName: 'Customer', phone: '+923001234567',
      address: '25 Integration Road', area: 'Test Colony', city: 'Karachi', postalCode: '74000',
    },
  });
  assert.equal(updated.payload.user.address, '25 Integration Road');
  assert.equal((await User.findById(journeyCustomer._id)).city, 'Karachi');

  const checkoutPayload = {
    checkoutToken: crypto.randomUUID(),
    items: [{ productId: optionalProduct.id, quantity: 1 }],
    fullName: 'Journey Customer', phone: '+923001234567', email,
    addressLine: '25 Integration Road', area: 'Test Colony', city: 'Karachi',
    postalCode: '74000', deliveryNotes: '',
  };
  const checkout = await request('/api/orders', { method: 'POST', cookie: sessionCookie, body: checkoutPayload });
  assert.equal(checkout.response.status, 201, checkout.text);
  journeyOrder = await Order.findOne({ checkoutToken: checkoutPayload.checkoutToken });
  assert.ok(journeyOrder);
  assert.equal(journeyOrder.customer.toString(), journeyCustomer._id.toString());
  assert.equal(journeyOrder.items[0].quantity, 1);
  assert.equal((await Product.findById(optionalProduct.id)).stock, 4);

  const duplicateCheckout = await request('/api/orders', { method: 'POST', cookie: sessionCookie, body: checkoutPayload });
  assert.equal(duplicateCheckout.response.status, 200, duplicateCheckout.text);
  assert.equal(duplicateCheckout.payload.order.orderNumber, journeyOrder.orderNumber);
  const accountOrders = await request('/api/account/orders', { cookie: sessionCookie });
  assert.ok(accountOrders.payload.orders.some((order) => order.orderNumber === journeyOrder.orderNumber));
  const adminOrders = await request('/api/admin/orders', { cookie: adminCookie });
  assert.ok(adminOrders.payload.orders.some((order) => order.orderNumber === journeyOrder.orderNumber));
  const tracked = await request(`/api/orders/${journeyOrder.orderNumber}/track?contact=${encodeURIComponent(email)}`, { cookie: null });
  assert.equal(tracked.payload.order.orderNumber, journeyOrder.orderNumber);

  const cancelled = await request(`/api/admin/orders/${journeyOrder.id}`, {
    method: 'PATCH', cookie: adminCookie, body: { status: 'CANCELLED', adminNotes: 'integration test cleanup' },
  });
  assert.equal(cancelled.payload.order.status, 'CANCELLED');
  assert.equal((await Product.findById(optionalProduct.id)).stock, 5);

  const logout = await request('/api/auth/logout', { method: 'POST', cookie: sessionCookie });
  assert.equal(logout.response.status, 204);
  assert.match(logout.response.headers.get('set-cookie') || '', /Expires=Thu, 01 Jan 1970/i);
  const secondLogin = await request('/api/auth/login', { method: 'POST', cookie: null, body: { email, password } });
  assert.equal(secondLogin.response.status, 200, secondLogin.text);
});

test('existing public API routes remain available after product writes', async () => {
  const health = await request('/api/health', { cookie: undefined });
  assert.equal(health.response.status, 200, health.text);
  assert.equal(health.payload.status, 'ok');
  assert.equal(typeof health.payload.release, 'string');

  const products = await request('/api/products', { cookie: undefined });
  assert.equal(products.response.status, 200, products.text);
  assert.ok(products.payload.products.some((product) => product.id === optionalProduct.id));
  assert.ok(products.payload.products.some((product) => product.id === uploadedProduct.id));

  const categories = await request('/api/categories', { cookie: undefined });
  assert.equal(categories.response.status, 200, categories.text);
  assert.ok(categories.payload.categories.some((item) => item._id === String(category._id)));

  const detail = await request(`/api/products/${encodeURIComponent(uploadedProduct.slug)}`, { cookie: undefined });
  assert.equal(detail.response.status, 200, detail.text);
  assert.equal(detail.payload.product.id, uploadedProduct.id);

  const unknownApi = await request('/api/not-a-real-endpoint', { cookie: undefined });
  assert.equal(unknownApi.response.status, 404);
  assert.match(unknownApi.response.headers.get('content-type'), /application\/json/);
});
