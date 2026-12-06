import crypto from 'node:crypto';
import path from 'node:path';
import { Client } from 'pg';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../src/db.js';
import { Category, Order, Product, StoreSettings, User } from '../src/models.js';
import { inferProductTypeFromCategory, normalizeProductType } from '../../frontend/src/catalog-taxonomy.js';

const pg = new Client({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'tahirs_frame_db',
  user: process.env.DB_USER || 'tahirs_frame_app',
  password: process.env.DB_PASSWORD || '',
  connectionTimeoutMillis: 10000,
});

const imageUrl = (value) => {
  let cleaned = String(value || '').replaceAll('\\', '/').replace(/^\/+/, '');
  if (cleaned.startsWith('media/')) cleaned = cleaned.slice('media/'.length);
  if (!cleaned || cleaned.split('/').includes('..')) return '';
  return `/media/${cleaned.split('/').map(encodeURIComponent).join('/')}`;
};
const number = (value, fallback = 0) => {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
};
const dateOrNow = (value) => value ? new Date(value) : new Date();
const statuses = new Set(['PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED']);
const read = async (table, selection = '*') => (await pg.query(`SELECT ${selection} FROM ${table}`)).rows;
const counts = { categories: 0, products: 0, productImages: 0, customers: 0, orders: 0, orderItems: 0, missingEmails: 0, skippedExisting: 0 };
let postgresConnected = false;
let transactionOpen = false;

try {
  await connectDatabase();
  await pg.connect();
  postgresConnected = true;
  await pg.query('BEGIN READ ONLY');
  transactionOpen = true;

  const categories = await read('catalog_category');
  const products = await read('catalog_product');
  const productImages = await read('catalog_productimage');
  const users = await read('auth_user', 'id, username, email, first_name, last_name, is_staff, is_superuser, is_active, date_joined');
  const profiles = await read('accounts_customerprofile');
  const orders = await read('orders_order');
  const orderItems = await read('orders_orderitem');
  const history = await read('orders_orderstatushistory');
  const storeSettings = await read('core_storesettings');
  const cityRates = await read('core_cityshippingrate');

  const categoryIds = new Map();
  for (const row of categories) {
    const existing = await Category.findOne({ legacyId: row.id });
    const category = existing || await Category.create({
      legacyId: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description || '',
      image: imageUrl(row.image),
      isFeatured: Boolean(row.is_featured),
      isActive: Boolean(row.is_active),
      ordering: number(row.ordering),
      seoTitle: row.seo_title || '',
      seoDescription: row.seo_description || '',
    });
    if (existing) counts.skippedExisting += 1;
    else counts.categories += 1;
    categoryIds.set(Number(row.id), category._id);
  }

  const imagesByProduct = new Map();
  for (const row of productImages) {
    const list = imagesByProduct.get(Number(row.product_id)) || [];
    list.push({
      legacyId: Number(row.id),
      url: imageUrl(row.image),
      altText: row.alt_text || '',
      isPrimary: Boolean(row.is_primary),
      ordering: number(row.ordering),
      createdAt: dateOrNow(row.created_at),
    });
    imagesByProduct.set(Number(row.product_id), list);
  }

  const productIds = new Map();
  for (const row of products) {
    const existing = await Product.findOne({ legacyId: row.id });
    const category = categories.find((item) => Number(item.id) === Number(row.category_id));
    const product = existing || await Product.create({
      legacyId: row.id,
      name: row.name,
      slug: row.slug,
      sku: row.sku,
      productType: normalizeProductType(row.product_type) || inferProductTypeFromCategory(category),
      category: categoryIds.get(Number(row.category_id)),
      shortDescription: row.short_description || '',
      fullDescription: row.full_description || '',
      regularPrice: number(row.regular_price),
      salePrice: row.sale_price === null ? null : number(row.sale_price),
      material: row.material || '',
      color: row.color || '',
      size: row.size || '',
      shape: row.shape || 'rectangle',
      width: row.width || '',
      height: row.height || '',
      depth: row.depth || '',
      photoSize: row.photo_size || '',
      frameWidth: row.frame_width || '',
      orientation: row.orientation || 'both',
      diameter: row.diameter || '',
      mountingInfo: row.mounting_info || '',
      careInstructions: row.care_instructions || '',
      stock: number(row.stock_quantity),
      lowStockThreshold: number(row.low_stock_threshold, 3),
      isFeatured: Boolean(row.is_featured),
      isBestSeller: Boolean(row.is_best_seller),
      isNewArrival: Boolean(row.is_new_arrival),
      isActive: Boolean(row.is_active),
      seoTitle: row.seo_title || '',
      seoDescription: row.seo_description || '',
      images: (imagesByProduct.get(Number(row.id)) || []).sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.ordering - b.ordering),
      createdAt: dateOrNow(row.created_at),
      updatedAt: dateOrNow(row.updated_at),
    });
    if (existing) counts.skippedExisting += 1;
    else counts.products += 1;
    productIds.set(Number(row.id), product._id);
  }
  counts.productImages = productImages.length;

  const profilesByUser = new Map(profiles.map((profile) => [Number(profile.user_id), profile]));
  const userIds = new Map();
  for (const row of users) {
    const email = String(row.email || '').trim().toLowerCase();
    if (!email) counts.missingEmails += 1;
    const normalizedEmail = email || `legacy-user-${row.id}@invalid.local`;
    const profile = profilesByUser.get(Number(row.id)) || {};
    const existing = await User.findOne({ legacyId: row.id });
    const user = existing || await User.create({
      legacyId: row.id,
      username: row.username || '',
      email: normalizedEmail,
      firstName: row.first_name || '',
      lastName: row.last_name || '',
      phone: profile.phone_number || '',
      address: profile.default_address || '',
      area: profile.area || '',
      city: profile.city || '',
      postalCode: profile.postal_code || '',
      passwordHash: await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12),
      passwordResetRequired: true,
      role: row.is_staff || row.is_superuser ? 'admin' : 'customer',
      isActive: Boolean(row.is_active),
      createdAt: dateOrNow(row.date_joined),
    });
    if (existing) counts.skippedExisting += 1;
    else counts.customers += 1;
    userIds.set(Number(row.id), user._id);
  }

  const historiesByOrder = new Map();
  for (const row of history) {
    const list = historiesByOrder.get(Number(row.order_id)) || [];
    list.push({
      status: statuses.has(row.status) ? row.status : 'PENDING',
      comment: row.comment || '',
      actor: userIds.get(Number(row.updated_by_id)) || null,
      createdAt: dateOrNow(row.created_at),
    });
    historiesByOrder.set(Number(row.order_id), list);
  }
  const itemsByOrder = new Map();
  for (const row of orderItems) {
    const list = itemsByOrder.get(Number(row.order_id)) || [];
    list.push({
      product: productIds.get(Number(row.product_id)) || null,
      productLegacyId: row.product_id === null ? null : Number(row.product_id),
      productName: row.product_name_snapshot,
      sku: row.sku_snapshot || '',
      unitPrice: number(row.unit_price_snapshot),
      quantity: number(row.quantity, 1),
      lineTotal: number(row.line_total),
      image: imageUrl(row.image_snapshot),
    });
    itemsByOrder.set(Number(row.order_id), list);
  }

  for (const row of orders) {
    const existing = await Order.findOne({ legacyId: row.id });
    if (existing) {
      counts.skippedExisting += 1;
      continue;
    }
    await Order.create({
      legacyId: row.id,
      orderNumber: row.order_number,
      checkoutToken: row.checkout_token || '',
      customer: userIds.get(Number(row.customer_id)) || null,
      customerLegacyId: row.customer_id === null ? null : Number(row.customer_id),
      fullName: row.full_name,
      phone: row.phone_number,
      email: String(row.email || '').toLowerCase(),
      addressLine: row.address_line,
      area: row.area || '',
      city: row.city || 'Karachi',
      postalCode: row.postal_code || '',
      deliveryNotes: row.delivery_notes || '',
      estimatedDeliveryDays: row.estimated_delivery_days || '3 to 5 working days',
      paymentMethod: row.payment_method || 'COD',
      subtotal: number(row.subtotal),
      deliveryFee: number(row.delivery_fee),
      grandTotal: number(row.grand_total),
      status: statuses.has(row.status) ? row.status : 'PENDING',
      adminNotes: row.admin_notes || '',
      items: itemsByOrder.get(Number(row.id)) || [],
      statusHistory: historiesByOrder.get(Number(row.id)) || [],
      createdAt: dateOrNow(row.created_at),
      updatedAt: dateOrNow(row.updated_at),
    });
    counts.orders += 1;
  }
  counts.orderItems = orderItems.length;

  const store = storeSettings[0];
  if (store) {
    const existing = await StoreSettings.findOne({ legacyId: store.id });
    if (existing) {
      counts.skippedExisting += 1;
    } else {
      await StoreSettings.create({
        legacyId: store.id,
        storeName: store.store_name,
        tagline: store.tagline,
        logo: imageUrl(store.logo),
        phone: store.phone,
        whatsapp: store.whatsapp,
        email: store.email,
        address: store.address,
        businessHours: store.business_hours,
        instagram: store.instagram,
        facebook: store.facebook,
        announcementText: store.announcement_text,
        isAnnouncementActive: Boolean(store.is_announcement_active),
        isShippingEnabled: Boolean(store.is_shipping_enabled),
        deliveryFee: number(store.delivery_fee),
        freeDeliveryThreshold: number(store.free_delivery_threshold),
        estimatedDeliveryDays: store.estimated_delivery_days_default,
        heroHeading: store.hero_heading,
        heroSubheading: store.hero_subheading,
        heroButtonText1: store.hero_button_text_1,
        heroButtonLink1: store.hero_button_link_1,
        heroButtonText2: store.hero_button_text_2,
        heroButtonLink2: store.hero_button_link_2,
        heroImage: imageUrl(store.hero_image),
        cityRates: cityRates.map((rate) => ({
          city: rate.city_name,
          fee: number(rate.delivery_fee),
          estimatedDays: rate.estimated_delivery_days,
          isActive: Boolean(rate.is_active),
        })),
      });
    }
  }

  await pg.query('ROLLBACK');
  transactionOpen = false;
  console.info('Read-only PostgreSQL migration completed.');
  console.info(JSON.stringify(counts, null, 2));
  if (counts.missingEmails) {
    console.warn(`${counts.missingEmails} migrated account(s) had no email and need an administrator to update the address before password reset.`);
  }
  console.info(`Original media remains at: ${path.resolve('media')}`);
} catch (error) {
  if (postgresConnected && transactionOpen) await pg.query('ROLLBACK').catch(() => undefined);
  console.error('Migration failed; PostgreSQL was queried read-only and was not modified.');
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await pg.end().catch(() => undefined);
  await disconnectDatabase().catch(() => undefined);
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect().catch(() => undefined);
}
