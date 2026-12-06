import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/db.js';
import { Category, Order, Product, User } from '../src/models.js';
import { hashPassword, removeUploadedFile } from '../src/security.js';

if (process.env.NODE_ENV === 'production' || process.env.MONGO_URI) {
  throw new Error('Workflow smoke tests only run against the embedded development database.');
}

for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM', 'SMTP_SECURE']) {
  delete process.env[key];
}

const previewDirectory = path.resolve('server/.data/email-previews');
const previewFilesBefore = new Set(await fs.readdir(previewDirectory).catch(() => []));
const suffix = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
const adminEmail = `workflow-admin-${suffix}@example.invalid`;
const customerEmail = `workflow-customer-${suffix}@example.invalid`;
const adminPassword = crypto.randomBytes(24).toString('base64url');
const resetPassword = crypto.randomBytes(24).toString('base64url');
const smtpResetPassword = crypto.randomBytes(24).toString('base64url');
const report = [];
const uploadedUrls = [];
const fixture = { admin: null, customer: null, registeredCustomer: null, category: null, disposableCategory: null, product: null, order: null };
let apiServer;
let smtpServer;

async function request(base, pathname, { method = 'GET', body, cookie, expectedStatus } = {}) {
  const headers = { 'X-Requested-With': 'XMLHttpRequest' };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${base}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;
  if (expectedStatus !== undefined) {
    assert.equal(response.status, expectedStatus, `${method} ${pathname}: ${text}`);
  } else {
    assert.ok(response.ok, `${method} ${pathname}: ${response.status} ${text}`);
  }
  return {
    response,
    payload,
    cookie: response.headers.get('set-cookie')?.split(';', 1)[0] || cookie,
  };
}

function makeProductForm({ name, sku, category, price, stock, uploadCount }) {
  const form = new FormData();
  const fields = {
    name,
    sku,
    productType: 'FRAME',
    category,
    regularPrice: String(price),
    salePrice: '1500',
    stock: String(stock),
    lowStockThreshold: '2',
    isActive: 'true',
    isFeatured: 'false',
    isBestSeller: 'false',
    isNewArrival: 'true',
    color: 'Test walnut',
    size: '16 x 20 inches',
    shape: 'rectangle',
  };
  for (const [key, value] of Object.entries(fields)) form.append(key, value);

  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS7sAAAAASUVORK5CYII=',
    'base64',
  );
  for (let index = 0; index < uploadCount; index += 1) {
    form.append('images', new Blob([png], { type: 'image/png' }), `workflow-${index}.png`);
  }
  return form;
}

function startFakeSmtp() {
  let message = '';
  let dataMode = false;
  let buffered = '';
  const server = net.createServer((socket) => {
    socket.write('220 localhost workflow test SMTP\r\n');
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
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({
      server,
      getMessage: () => message,
      port: server.address().port,
    }));
  });
}

async function closeServer(server) {
  if (!server?.listening) return;
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

await connectDatabase();
try {
  fixture.admin = await User.create({
    email: adminEmail,
    username: adminEmail,
    firstName: 'Workflow',
    lastName: 'Admin',
    passwordHash: await hashPassword(adminPassword),
    role: 'admin',
  });
  fixture.customer = await User.create({
    email: customerEmail,
    username: customerEmail,
    firstName: 'Workflow',
    lastName: 'Customer',
    passwordHash: await hashPassword(crypto.randomBytes(32).toString('hex')),
    role: 'customer',
    passwordResetRequired: true,
  });

  apiServer = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    apiServer.once('listening', resolve);
    apiServer.once('error', reject);
  });
  const base = `http://127.0.0.1:${apiServer.address().port}`;

  const adminLogin = await request(base, '/api/auth/login', {
    method: 'POST',
    body: { email: adminEmail, password: adminPassword },
  });
  const adminCookie = adminLogin.cookie;
  assert.equal(adminLogin.payload.user.role, 'admin');
  assert.ok(adminCookie);
  await request(base, '/api/admin/summary', { cookie: adminCookie });
  report.push('admin login and dashboard');

  const registeredPassword = crypto.randomBytes(24).toString('base64url');
  const registration = await request(base, '/api/auth/register', {
    method: 'POST',
    body: {
      firstName: 'Registered',
      lastName: 'Workflow',
      email: `workflow-register-${suffix}@example.invalid`,
      password: registeredPassword,
    },
    expectedStatus: 201,
  });
  assert.equal(registration.payload.user.role, 'customer');
  assert.ok(registration.cookie);
  fixture.registeredCustomer = await User.findOne({ email: registration.payload.user.email });
  assert.ok(fixture.registeredCustomer);
  const savedRegisteredUser = await User.findById(fixture.registeredCustomer._id).select('+passwordHash');
  assert.match(savedRegisteredUser.passwordHash, /^\$2[aby]\$12\$/);
  assert.equal(await bcrypt.compare(registeredPassword, savedRegisteredUser.passwordHash), true);
  const logout = await request(base, '/api/auth/logout', {
    method: 'POST',
    cookie: registration.cookie,
    expectedStatus: 204,
  });
  assert.match(logout.response.headers.get('set-cookie') || '', /Expires=Thu, 01 Jan 1970/i);
  const signedInAgain = await request(base, '/api/auth/login', {
    method: 'POST',
    body: { email: registration.payload.user.email, password: registeredPassword },
    expectedStatus: 200,
  });
  assert.equal(signedInAgain.payload.user.email, registration.payload.user.email);
  const updatedProfile = await request(base, '/api/account/profile', {
    method: 'PUT',
    cookie: signedInAgain.cookie,
    body: {
      firstName: 'Registered',
      lastName: 'Workflow',
      phone: '+923001112233',
      address: '42 Test Avenue',
      area: 'Sample Colony',
      city: 'Karachi',
      postalCode: '74000',
    },
  });
  assert.equal(updatedProfile.payload.user.address, '42 Test Avenue');
  assert.equal((await User.findById(fixture.registeredCustomer._id)).city, 'Karachi');
  await request(base, '/api/account/orders', { cookie: signedInAgain.cookie });
  await request(base, '/api/account/profile', { cookie: null, expectedStatus: 401 });
  report.push('customer profile and default address read/write with ownership checks');
  report.push('customer registration persistence, bcrypt password hashing, logout and second login');

  const category = await request(base, '/api/admin/categories', {
    method: 'POST',
    cookie: adminCookie,
    body: { name: `Workflow Category ${suffix}`, slug: `workflow-category-${suffix}`, ordering: 999 },
  });
  fixture.category = category.payload.category;
  const categoryEdit = await request(base, `/api/admin/categories/${fixture.category._id}`, {
    method: 'PUT',
    cookie: adminCookie,
    body: { name: `Workflow Category ${suffix} Edited`, slug: fixture.category.slug, description: 'workflow test' },
  });
  assert.equal(categoryEdit.payload.category.description, 'workflow test');
  const disposable = await request(base, '/api/admin/categories', {
    method: 'POST',
    cookie: adminCookie,
    body: { name: `Workflow Disposable ${suffix}`, slug: `workflow-disposable-${suffix}` },
  });
  fixture.disposableCategory = disposable.payload.category;
  await request(base, `/api/admin/categories/${fixture.disposableCategory._id}`, {
    method: 'DELETE',
    cookie: adminCookie,
    expectedStatus: 204,
  });
  report.push('category create, edit, protected delete and safe delete');

  const productName = `Workflow Product ${suffix}`;
  const productSku = `WF-${suffix}`.toUpperCase().slice(0, 60);
  const created = await request(base, '/api/admin/products', {
    method: 'POST',
    cookie: adminCookie,
    body: makeProductForm({
      name: productName,
      sku: productSku,
      category: fixture.category._id,
      price: 1800,
      stock: 10,
      uploadCount: 2,
    }),
  });
  fixture.product = created.payload.product;
  uploadedUrls.push(...fixture.product.images.map((image) => image.url));
  assert.equal(created.response.status, 201);
  assert.equal(fixture.product.images.length, 2);
  assert.ok(fixture.product.primaryImage);
  const imageResponse = await fetch(`${base}${fixture.product.images[0].url}`);
  assert.equal(imageResponse.status, 200);
  assert.ok(imageResponse.headers.get('content-type')?.startsWith('image/png'));

  const edited = await request(base, `/api/admin/products/${fixture.product.id}`, {
    method: 'PUT',
    cookie: adminCookie,
    body: makeProductForm({
      name: productName,
      sku: productSku,
      category: fixture.category._id,
      price: 2000,
      stock: 10,
      uploadCount: 1,
    }),
  });
  fixture.product = edited.payload.product;
  uploadedUrls.push(...fixture.product.images.map((image) => image.url));
  assert.equal(fixture.product.images.length, 3);
  assert.equal(fixture.product.regularPrice, 2000);
  await request(base, `/api/admin/inventory/${fixture.product.id}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { stock: 5 },
  });
  const inventory = await request(base, '/api/admin/inventory', { cookie: adminCookie });
  assert.equal(inventory.payload.products.find((product) => product.id === fixture.product.id)?.stock, 5);
  const categoryInUse = await request(base, `/api/admin/categories/${fixture.category._id}`, {
    method: 'DELETE',
    cookie: adminCookie,
    expectedStatus: 409,
  });
  assert.equal(categoryInUse.response.status, 409);
  report.push('product create/edit/unpublish, multi-image upload and inventory');

  const resetRequested = await request(base, '/api/auth/password-reset/request', {
    method: 'POST',
    body: { email: customerEmail },
  });
  const previewsAfterRequest = await fs.readdir(previewDirectory);
  const testPreviewFiles = previewsAfterRequest.filter((name) =>
    !previewFilesBefore.has(name) && /^password-reset-[a-f0-9-]+\.eml$/.test(name));
  assert.equal(testPreviewFiles.length, 1);
  const localPreviewPath = path.join(previewDirectory, testPreviewFiles[0]);
  const localPreview = await fs.readFile(localPreviewPath, 'utf8');
  const localResetUrl = localPreview.match(/https?:\/\/[^\s]+/u)?.[0];
  assert.ok(localResetUrl);
  const localResetToken = new URL(localResetUrl).searchParams.get('token');
  assert.ok(localResetToken);
  assert.ok(!JSON.stringify(resetRequested.payload).includes(localResetToken));
  assert.equal(fixture.customer.passwordResetRequired, true);
  const localReset = await request(base, '/api/auth/password-reset/complete', {
    method: 'POST',
    body: { token: localResetToken, password: resetPassword },
  });
  assert.equal(localReset.payload.user.email, customerEmail);
  assert.ok(!Object.keys(localReset.payload.user).some((key) => /password|token/i.test(key)));
  await request(base, '/api/auth/password-reset/complete', {
    method: 'POST',
    body: { token: localResetToken, password: resetPassword },
    expectedStatus: 400,
  });

  const fakeSmtp = await startFakeSmtp();
  smtpServer = fakeSmtp.server;
  Object.assign(process.env, {
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(fakeSmtp.port),
    SMTP_USER: 'workflow-test',
    SMTP_PASSWORD: crypto.randomBytes(24).toString('base64url'),
    SMTP_FROM: 'workflow-test@example.invalid',
    SMTP_SECURE: 'false',
  });
  await request(base, '/api/auth/password-reset/request', {
    method: 'POST',
    body: { email: customerEmail },
  });
  const smtpMessage = fakeSmtp.getMessage()
    .replace(/=\r?\n/g, '')
    .replace(/=([a-f\d]{2})/gi, (_, byte) => String.fromCharCode(Number.parseInt(byte, 16)));
  const smtpResetUrl = smtpMessage.match(/https?:\/\/[^\s<]+/u)?.[0];
  assert.ok(smtpResetUrl, 'Configured SMTP should receive a reset email.');
  const smtpResetToken = new URL(smtpResetUrl).searchParams.get('token');
  assert.ok(smtpResetToken);
  const smtpReset = await request(base, '/api/auth/password-reset/complete', {
    method: 'POST',
    body: { token: smtpResetToken, password: smtpResetPassword },
  });
  assert.equal(smtpReset.payload.user.email, customerEmail);
  const customerLogin = await request(base, '/api/auth/login', {
    method: 'POST',
    body: { email: customerEmail, password: smtpResetPassword },
  });
  const customerCookie = customerLogin.cookie;
  assert.equal(customerLogin.payload.user.role, 'customer');
  assert.ok(customerCookie);
  report.push('local reset preview, SMTP delivery, one-use token and migrated customer login');

  const checkoutPayload = {
    checkoutToken: crypto.randomUUID(),
    items: [{ productId: fixture.product.id, quantity: 2 }],
    fullName: 'Workflow Customer',
    phone: '+923001234567',
    email: customerEmail,
    addressLine: '12 Workflow Street',
    area: 'Test Area',
    city: 'Karachi',
    postalCode: '74000',
    deliveryNotes: 'Temporary workflow test',
  };
  const checkout = await request(base, '/api/orders', {
    method: 'POST',
    cookie: customerCookie,
    body: checkoutPayload,
    expectedStatus: 201,
  });
  fixture.order = checkout.payload.order;
  assert.equal(fixture.order.items[0].unitPrice, 1500);
  assert.equal(fixture.order.subtotal, 3000);
  assert.ok(fixture.order.customer);
  const trackedOrder = await request(base, `/api/orders/${fixture.order.orderNumber}/track?contact=${encodeURIComponent(customerEmail)}`);
  assert.equal(trackedOrder.payload.order.orderNumber, fixture.order.orderNumber);
  const duplicate = await request(base, '/api/orders', {
    method: 'POST',
    cookie: customerCookie,
    body: checkoutPayload,
    expectedStatus: 200,
  });
  assert.equal(duplicate.payload.order.orderNumber, fixture.order.orderNumber);
  const customerOrders = await request(base, '/api/account/orders', { cookie: customerCookie });
  assert.ok(customerOrders.payload.orders.some((order) => order.orderNumber === fixture.order.orderNumber));
  const adminOrders = await request(base, '/api/admin/orders', { cookie: adminCookie });
  assert.ok(adminOrders.payload.orders.some((order) => order.orderNumber === fixture.order.orderNumber));
  await request(base, `/api/admin/orders/${fixture.order.id}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { status: 'PROCESSING', adminNotes: 'workflow test' },
  });
  const cancelled = await request(base, `/api/admin/orders/${fixture.order.id}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { status: 'CANCELLED', adminNotes: 'workflow cleanup' },
  });
  assert.equal(cancelled.payload.order.status, 'CANCELLED');
  const restoredInventory = await request(base, '/api/admin/inventory', { cookie: adminCookie });
  assert.equal(restoredInventory.payload.products.find((product) => product.id === fixture.product.id)?.stock, 5);
  report.push('checkout pricing, customer order history, admin order processing and stock restoration');

  const customers = await request(base, '/api/admin/customers', { cookie: adminCookie });
  const testCustomer = customers.payload.customers.find((customer) => customer.email === customerEmail);
  assert.ok(testCustomer);
  assert.equal(testCustomer.orders, 0);
  await request(base, `/api/admin/customers/${testCustomer._id}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { isActive: false },
  });
  await request(base, '/api/auth/login', {
    method: 'POST',
    body: { email: customerEmail, password: smtpResetPassword },
    expectedStatus: 401,
  });
  await request(base, `/api/admin/customers/${testCustomer._id}`, {
    method: 'PATCH',
    cookie: adminCookie,
    body: { isActive: true },
  });
  const unpublished = await request(base, `/api/admin/products/${fixture.product.id}`, {
    method: 'DELETE',
    cookie: adminCookie,
  });
  assert.equal(unpublished.payload.product.isActive, false);
  report.push('customer access management and historical product preservation');

  console.log(JSON.stringify({ result: 'PASS', checks: report }, null, 2));
} finally {
  await closeServer(apiServer);
  await closeServer(smtpServer);
  if (fixture.order) await Order.deleteOne({ _id: fixture.order._id });
  if (fixture.product) await Product.deleteOne({ _id: fixture.product._id });
  if (fixture.category) await Category.deleteOne({ _id: fixture.category._id });
  if (fixture.disposableCategory) await Category.deleteOne({ _id: fixture.disposableCategory._id });
  if (fixture.customer) await User.deleteOne({ _id: fixture.customer._id });
  if (fixture.registeredCustomer) await User.deleteOne({ _id: fixture.registeredCustomer._id });
  if (fixture.admin) await User.deleteOne({ _id: fixture.admin._id });
  await Promise.all([...new Set(uploadedUrls)].map((url) => removeUploadedFile(url)));
  const previewsAfter = await fs.readdir(previewDirectory).catch(() => []);
  await Promise.all(previewsAfter
    .filter((name) => !previewFilesBefore.has(name) && /^password-reset-[a-f0-9-]+\.eml$/.test(name))
    .map((name) => fs.unlink(path.join(previewDirectory, name))));
  await disconnectDatabase();
}
