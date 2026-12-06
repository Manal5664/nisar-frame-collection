import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { chromium } from 'playwright';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Category, Order, Product, User } from '../server/src/models.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const archivePath = path.resolve(process.argv[2] || path.join(root, 'deploy/nisar-frame-catalog-final-verified-20261207.zip'));
const npmCli = process.env.NPM_CLI_PATH || path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
const suffix = crypto.randomBytes(5).toString('hex');
const isolatedDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'nisar-hostinger-release-'));
const extractedDirectory = path.join(isolatedDirectory, 'app');
const mediaDirectory = path.join(isolatedDirectory, 'media');
const nodeModulesBin = path.join(extractedDirectory, 'node_modules', '.bin');
const node22Directory = path.dirname(process.execPath);
const webOrigin = 'https://nisarframecollection.com';
const secret = 'temporary-extracted-release-validation-secret-8732';
let memory;
let serverProcess;
let browser;
let mongoConnected = false;
let output = '';

function freePort() {
  return new Promise((resolve, reject) => {
    const listener = net.createServer();
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', () => {
      const { port } = listener.address();
      listener.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

function run(command, args, options = {}) {
  execFileSync(command, args, { stdio: 'inherit', ...options });
}

async function api(base, route, { method = 'GET', origin = webOrigin, cookie, body } = {}) {
  const headers = { Origin: origin, 'X-Requested-With': 'XMLHttpRequest' };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${base}${route}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch { /* Report unexpected HTML with the status below. */ }
  return { response, text, payload };
}

try {
  assert.match(process.versions.node, /^22\./, `Run this verifier with Node 22; got ${process.version}.`);
  await fs.mkdir(extractedDirectory, { recursive: true });
  run('python', ['-c', [
    'import pathlib, sys, zipfile',
    'archive, target = map(pathlib.Path, sys.argv[1:])',
    'with zipfile.ZipFile(archive) as z:',
    '  names = z.namelist()',
    '  assert all(not pathlib.PurePosixPath(n).is_absolute() and ".." not in pathlib.PurePosixPath(n).parts for n in names), "unsafe archive path"',
    '  z.extractall(target)',
  ].join('\n'), archivePath, extractedDirectory]);

  const packageInfo = JSON.parse(await fs.readFile(path.join(extractedDirectory, 'package.json'), 'utf8'));
  const lockInfo = JSON.parse(await fs.readFile(path.join(extractedDirectory, 'package-lock.json'), 'utf8'));
  const manifest = JSON.parse(await fs.readFile(path.join(extractedDirectory, 'release-manifest.json'), 'utf8'));
  const archiveNames = new Set(execFileSync('python', ['-c', 'import sys,zipfile; print("\\n".join(zipfile.ZipFile(sys.argv[1]).namelist()))', archivePath], { encoding: 'utf8' }).trim().split(/\r?\n/));
  for (const required of ['server.js', 'package.json', 'package-lock.json', 'server/src/index.js', 'server/scripts/diagnose-product-catalog.js', 'release-manifest.json']) {
    assert.ok(archiveNames.has(required), `Archive is missing ${required}.`);
  }
  assert.equal(await fs.readFile(path.join(extractedDirectory, '.node-version'), 'utf8').then((value) => value.trim()), '22');
  assert.equal(manifest.hostinger_entry_file, 'server.js');
  assert.equal(manifest.node_engine, '>=22.12.0 <25');
  assert.deepEqual(lockInfo.packages[''].dependencies, packageInfo.dependencies);
  for (const name of archiveNames) {
    const normalized = name.toLowerCase().split('/');
    assert.ok(!normalized.some((part) => ['node_modules', '.data', 'media', 'backups', '.git'].includes(part)), `Forbidden archive path: ${name}`);
    assert.ok(!/\.zip$/i.test(name), `Nested archive found: ${name}`);
    const basename = path.posix.basename(name).toLowerCase();
    if (basename.endsWith('.env.example')) {
      assert.match(await fs.readFile(path.join(extractedDirectory, name), 'utf8'), /replace-with-/i, `Environment example must contain placeholders only: ${name}`);
    } else {
      assert.ok(!/^(\.env(?:\..*)?|.*\.env(?:\..*)?)$/i.test(basename), `Environment file found: ${name}`);
    }
  }

  const installEnv = {
    ...process.env,
    PATH: `${node22Directory};${nodeModulesBin};${process.env.PATH}`,
  };
  run(process.execPath, [npmCli, 'install', '--omit=dev', '--no-audit', '--no-fund'], {
    cwd: extractedDirectory,
    env: installEnv,
  });
  run(process.execPath, [npmCli, 'ls', '--omit=dev', '--depth=0'], { cwd: extractedDirectory, env: installEnv });

  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  const databaseName = `nisar_release_verify_${suffix}`;
  const mongoUri = memory.getUri(databaseName);
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 15000 });
  mongoConnected = true;

  const frames = await Category.create({ name: 'Wall Frames', slug: `wall-frames-${suffix}` });
  const mirrors = await Category.create({ name: 'Wall Mirrors', slug: `wall-mirrors-${suffix}` });
  const clocks = await Category.create({ name: 'Wall Clocks', slug: `wall-clocks-${suffix}` });
  const decor = await Category.create({ name: 'Home Decor', slug: `home-decor-${suffix}` });
  const frameProduct = await Product.create({
    name: `99 Allah names ${suffix}`,
    slug: `99-allah-names-${suffix}`,
    sku: `REL-F-${suffix}`,
    productType: 'FRAME',
    category: frames._id,
    shortDescription: 'Allah calligraphy frame',
    fullDescription: 'Calligraphy and Islamic frame fixture for release verification.',
    keywords: ['Allah', 'Islamic art', 'calligraphy'],
    regularPrice: 25000,
    salePrice: null,
    stock: 25,
    shape: 'round',
    size: '16 x 20 inches',
    isActive: true,
    isFeatured: true,
  });
  const categoryFixtures = [
    [mirrors, 'MIRROR', 'Release Mirror'],
    [clocks, 'CLOCK', 'Release Clock'],
    [decor, 'DECOR', 'Release Decor'],
  ];
  for (const [category, productType, name] of categoryFixtures) {
    await Product.create({
      name: `${name} ${suffix}`,
      slug: `${name.toLowerCase().replaceAll(' ', '-')}-${suffix}`,
      sku: `REL-${productType}-${suffix}`,
      productType,
      category: category._id,
      regularPrice: 15000,
      salePrice: null,
      stock: 8,
      isActive: true,
    });
  }
  const adminEmail = `release-admin-${suffix}@example.invalid`;
  const adminPassword = 'temporary-release-admin-password';
  await User.create({
    email: adminEmail,
    username: adminEmail,
    passwordHash: await bcrypt.hash(adminPassword, 4),
    role: 'admin',
  });

  const apiPort = await freePort();
  const base = `http://127.0.0.1:${apiPort}`;
  serverProcess = spawn(process.execPath, ['server.js'], {
    cwd: extractedDirectory,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(apiPort),
      HOST: '127.0.0.1',
      JWT_SECRET: secret,
      MONGO_URI: mongoUri,
      WEB_ORIGIN: webOrigin,
      MEDIA_DIRECTORY: mediaDirectory,
      TRUST_PROXY_HOPS: '0',
      SEARCH_INDEXING_ENABLED: 'true',
      SMTP_HOST: '', SMTP_USER: '', SMTP_PASSWORD: '', SMTP_FROM: '',
      SMTP_PORT: '587', SMTP_SECURE: 'false',
      PATH: `${node22Directory};${nodeModulesBin};${process.env.PATH}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  serverProcess.stdout.on('data', (chunk) => { output += chunk.toString(); });
  serverProcess.stderr.on('data', (chunk) => { output += chunk.toString(); });

  let health;
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (serverProcess.exitCode !== null) throw new Error(`Extracted server exited early.\n${output}`);
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) { health = await response.json(); break; }
    } catch { /* Wait for app startup. */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(health?.status, 'ok', `Extracted server did not become healthy.\n${output}`);
  assert.equal(health.database, 'connected');
  assert.equal(health.release, manifest.release_id);

  const customerEmail = `release-customer-${suffix}@example.invalid`;
  const register = await api(base, '/api/auth/register', {
    method: 'POST', body: { firstName: 'Release', lastName: 'Customer', email: customerEmail, password: 'release-customer-password' },
  });
  assert.equal(register.response.status, 201, register.text);
  const customerCookie = register.response.headers.get('set-cookie')?.split(';', 1)[0];
  assert.ok(customerCookie);
  const login = await api(base, '/api/auth/login', {
    method: 'POST', cookie: null, body: { email: customerEmail, password: 'release-customer-password' },
  });
  assert.equal(login.response.status, 200, login.text);
  assert.equal(login.payload.user.email, customerEmail);

  const wwwRegister = await api(base, '/api/auth/register', {
    method: 'POST', origin: 'https://www.nisarframecollection.com',
    body: { firstName: 'WWW', email: `release-www-${suffix}@example.invalid`, password: 'release-www-password' },
  });
  assert.equal(wwwRegister.response.status, 201, `WWW origin rejected: ${wwwRegister.text}`);
  const canonicalRegister = await api(base, '/api/auth/register', {
    method: 'POST', origin: webOrigin,
    body: { firstName: 'Canonical', email: `release-canonical-${suffix}@example.invalid`, password: 'release-canonical-password' },
  });
  assert.equal(canonicalRegister.response.status, 201, `Non-WWW origin rejected: ${canonicalRegister.text}`);

  const categories = await api(base, '/api/categories');
  assert.equal(categories.response.status, 200, categories.text);
  for (const name of ['Wall Frames', 'Wall Mirrors', 'Wall Clocks', 'Home Decor']) {
    assert.ok(categories.payload.categories.some((item) => item.name === name), `Category missing: ${name}`);
  }
  for (const term of ['allah', 'ALLAH', '99', '99 Allah names']) {
    const result = await api(base, `/api/products?q=${encodeURIComponent(term)}`);
    assert.ok(result.payload.products.some((item) => item.id === String(frameProduct._id)), `Search missed fixture: ${term}`);
  }

  const facets = [
    ['q', '99'], ['type', 'FRAME'], ['category', frames.slug], ['shape', 'round'],
    ['size', '16 x 20'], ['minPrice', '24000'], ['maxPrice', '26000'], ['inStock', 'true'],
  ];
  for (let mask = 0; mask < 256; mask += 1) {
    const params = new URLSearchParams();
    for (let index = 0; index < facets.length; index += 1) {
      if (mask & (1 << index)) params.set(...facets[index]);
    }
    const result = await api(base, `/api/products?${params.toString()}`);
    assert.ok(result.payload.products.some((item) => item.id === String(frameProduct._id)), `Catalog filter combination failed: ${mask} ${params}`);
  }

  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const storefront = await page.goto(`${base}/frames?type=FRAME&q=allah`);
  assert.equal(storefront.status(), 200);
  await page.getByRole('link', { name: frameProduct.name }).waitFor();
  await page.goto(`${base}/category/${frames.slug}?q=allah`);
  await page.getByRole('link', { name: frameProduct.name }).waitFor();
  await page.goto(`${base}/mirrors?type=MIRROR`);
  await page.getByRole('link', { name: new RegExp(`Release Mirror ${suffix}`) }).waitFor();
  await page.goto(`${base}/clocks?type=CLOCK`);
  await page.getByRole('link', { name: new RegExp(`Release Clock ${suffix}`) }).waitFor();
  await page.goto(`${base}/shop?type=DECOR`);
  await page.getByRole('link', { name: new RegExp(`Release Decor ${suffix}`) }).waitFor();
  await page.close();

  const adminLogin = await api(base, '/api/auth/login', {
    method: 'POST', cookie: null, body: { email: adminEmail, password: adminPassword },
  });
  assert.equal(adminLogin.response.status, 200, adminLogin.text);
  const adminCookie = adminLogin.response.headers.get('set-cookie')?.split(';', 1)[0];
  assert.ok(adminCookie);
  const adminSummary = await api(base, '/api/admin/summary', { cookie: adminCookie });
  assert.equal(adminSummary.response.status, 200, adminSummary.text);
  const inventoryUpdate = await api(base, `/api/admin/inventory/${frameProduct._id}`, {
    method: 'PATCH', cookie: adminCookie, body: { stock: 23 },
  });
  assert.equal(inventoryUpdate.response.status, 200, inventoryUpdate.text);

  const checkoutToken = crypto.randomUUID();
  const checkout = await api(base, '/api/orders', {
    method: 'POST', cookie: customerCookie,
    body: {
      checkoutToken,
      items: [{ productId: String(frameProduct._id), quantity: 1 }],
      fullName: 'Release Customer', phone: '+923001234567', email: customerEmail,
      addressLine: '12 Release Verification Road', area: 'Test Area', city: 'Karachi', postalCode: '74000',
    },
  });
  assert.equal(checkout.response.status, 201, checkout.text);
  const persistedOrder = await Order.findOne({ checkoutToken }).lean();
  assert.ok(persistedOrder, 'Checkout order was not persisted in the disposable database.');
  const tracked = await api(base, `/api/orders/${persistedOrder.orderNumber}/track?contact=${encodeURIComponent(customerEmail)}`);
  assert.equal(tracked.response.status, 200, tracked.text);
  assert.equal(tracked.payload.order.orderNumber, persistedOrder.orderNumber);

  console.log(JSON.stringify({
    node: process.version,
    releaseId: manifest.release_id,
    install: 'passed with npm --omit=dev',
    startup: 'passed via root server.js',
    apiHealth: health,
    registrations: ['canonical origin', 'WWW origin'],
    customerLogin: 'passed',
    checkoutOrderPersistence: 'passed on disposable MongoMemoryReplSet',
    orderTracking: 'passed',
    adminSummaryAndInventory: 'passed',
    categories: ['Wall Frames', 'Wall Mirrors', 'Wall Clocks', 'Home Decor'],
    searches: ['allah', 'ALLAH', '99', '99 Allah names'],
    filterCombinations: 256,
    browserRoutes: ['/frames', '/category/:slug', '/mirrors', '/clocks', '/shop?type=DECOR'],
  }, null, 2));
} catch (error) {
  console.error(error.stack || error);
  if (output) console.error(output);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (serverProcess && serverProcess.exitCode === null) {
    serverProcess.kill('SIGTERM');
    await new Promise((resolve) => {
      const timer = setTimeout(() => { serverProcess.kill('SIGKILL'); resolve(); }, 5000);
      serverProcess.once('exit', () => { clearTimeout(timer); resolve(); });
    });
  }
  if (mongoConnected) await mongoose.disconnect().catch(() => {});
  if (memory) await memory.stop().catch(() => {});
  await fs.rm(isolatedDirectory, { recursive: true, force: true }).catch(() => {});
}
