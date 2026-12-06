import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import { z } from 'zod';
import { config } from './config.js';
import { sendPasswordResetEmail } from './password-reset-email.js';
import { buildRobotsTxt, buildSitemapXml, escapeHtml, renderSeoDocument } from './seo.js';
import {
  CATEGORY_SEO,
  CONTACT_SEO,
  HOMEPAGE_SEO,
  LANDING_PAGE_SEO,
  PRODUCT_SEO,
} from '../../frontend/src/seo-content.js';
import {
  Category,
  Order,
  Product,
  StoreSettings,
  User,
} from './models.js';
import { inferProductTypeFromCategory, normalizeProductType } from '../../frontend/src/catalog-taxonomy.js';
import {
  asyncRoute,
  authenticate,
  clearSession,
  emailSchema,
  hashPassword,
  HttpError,
  imageUpload,
  issueSession,
  optionalAuthenticate,
  passwordSchema,
  requireAdmin,
  requireSameOrigin,
  removeUploadedFile,
  validate,
  verifyUploadedImages,
} from './security.js';

const app = express();
const statuses = ['PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED'];
const siteOrigin = new URL(config.webOrigin).origin;
const defaultSocialImage = new URL('/legacy-static/images/gallery-wall-hero.webp', siteOrigin).href;
const indexingEnabled = process.env.SEARCH_INDEXING_ENABLED === 'true';
const registrationSchema = z.object({
  firstName: z.string().trim().min(1).max(150),
  lastName: z.string().trim().max(150).default(''),
  email: emailSchema,
  password: passwordSchema,
});
const customerProfileSchema = z.object({
  firstName: z.string().trim().min(1).max(150),
  lastName: z.string().trim().max(150).default(''),
  phone: z.string().trim().max(40).default(''),
  address: z.string().trim().max(1500).default(''),
  area: z.string().trim().max(150).default(''),
  city: z.string().trim().max(100).default(''),
  postalCode: z.string().trim().max(20).default(''),
});
const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) });
const productSchema = z.object({
  name: z.string().trim().min(1).max(255),
  slug: z.preprocess((value) => value === '' || value === undefined ? undefined : value, z.string().trim().min(1).max(280).optional()),
  sku: z.preprocess((value) => value === '' || value === undefined ? undefined : value, z.string().trim().min(1).max(64).optional()),
  productType: z.preprocess((value) => {
    if (value === null || value === undefined || String(value).trim() === '') return undefined;
    return normalizeProductType(value) || value;
  }, z.enum(['FRAME', 'MIRROR', 'CLOCK', 'DECOR']).optional()),
  category: z.string().min(1),
  shortDescription: z.string().max(400).default(''),
  fullDescription: z.string().max(12000).default(''),
  keywords: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  regularPrice: z.coerce.number().finite().min(0).max(1000000000),
  salePrice: z.preprocess(
    (value) => value === '' || value === undefined ? null : value,
    z.union([z.null(), z.coerce.number().finite().min(0).max(1000000000)]),
  ),
  material: z.string().max(100).default(''),
  color: z.string().max(80).default(''),
  size: z.string().max(100).default(''),
  shape: z.string().max(30).default(''),
  width: z.string().max(50).default(''),
  height: z.string().max(50).default(''),
  depth: z.string().max(50).default(''),
  photoSize: z.string().max(80).default(''),
  frameWidth: z.string().max(80).default(''),
  orientation: z.string().max(30).default(''),
  diameter: z.string().max(80).default(''),
  mountingInfo: z.string().max(255).default(''),
  careInstructions: z.string().max(2000).default(''),
  stock: z.coerce.number().int().min(0).max(100000).default(0),
  lowStockThreshold: z.coerce.number().int().min(0).max(100000).default(3),
  isFeatured: z.preprocess((value) => value === undefined ? false : value === true || value === 'true', z.boolean()),
  isBestSeller: z.preprocess((value) => value === undefined ? false : value === true || value === 'true', z.boolean()),
  isNewArrival: z.preprocess((value) => value === undefined ? false : value === true || value === 'true', z.boolean()),
  isActive: z.preprocess((value) => value === undefined ? true : value === true || value === 'true', z.boolean()),
  seoTitle: z.string().max(255).default(''),
  seoDescription: z.string().max(1000).default(''),
});
const productUpdateSchema = productSchema.partial();
const categorySchema = z.object({
  name: z.string().trim().min(1).max(150),
  slug: z.string().trim().min(1).max(170).optional(),
  description: z.string().max(5000).default(''),
  image: z.string().max(500).default(''),
  isFeatured: z.preprocess((value) => value === undefined ? false : value === true || value === 'true', z.boolean()),
  isActive: z.preprocess((value) => value === undefined ? true : value === true || value === 'true', z.boolean()),
  ordering: z.coerce.number().int().min(0).default(0),
  seoTitle: z.string().max(200).default(''),
  seoDescription: z.string().max(1000).default(''),
});
const checkoutSchema = z.object({
  checkoutToken: z.string().uuid(),
  items: z.array(z.object({
    productId: z.string().min(1),
    quantity: z.coerce.number().int().min(1).max(99),
  })).min(1).max(50),
  fullName: z.string().trim().min(2).max(150),
  phone: z.string().trim().min(7).max(40),
  email: emailSchema,
  addressLine: z.string().trim().min(4).max(1500),
  area: z.string().max(150).default(''),
  city: z.string().trim().min(1).max(100),
  postalCode: z.string().max(20).default(''),
  deliveryNotes: z.string().max(1000).default(''),
});
const settingsSchema = z.object({
  storeName: z.string().trim().min(1).max(150),
  tagline: z.string().max(255).default(''),
  phone: z.string().max(50).default(''),
  whatsapp: z.string().max(50).default(''),
  email: z.string().max(254).default(''),
  address: z.string().max(2000).default(''),
  businessHours: z.string().max(150).default(''),
  instagram: z.string().max(500).default(''),
  facebook: z.string().max(500).default(''),
  announcementText: z.string().max(255).default(''),
  isAnnouncementActive: z.preprocess((value) => value === undefined ? true : value === true || value === 'true', z.boolean()),
  isShippingEnabled: z.preprocess((value) => value === undefined ? true : value === true || value === 'true', z.boolean()),
  deliveryFee: z.coerce.number().finite().min(0),
  freeDeliveryThreshold: z.coerce.number().finite().min(0),
  estimatedDeliveryDays: z.string().max(60).default(''),
  heroHeading: z.string().max(255).default(''),
  heroSubheading: z.string().max(2000).default(''),
  heroButtonText1: z.string().max(50).default(''),
  heroButtonLink1: z.string().max(200).default('/frames'),
  heroButtonText2: z.string().max(50).default(''),
  heroButtonLink2: z.string().max(200).default('/mirrors'),
  heroImage: z.string().max(500).default(''),
  cityRates: z.array(z.object({
    city: z.string().trim().min(1).max(100),
    fee: z.coerce.number().finite().min(0),
    estimatedDays: z.string().max(60).default(''),
    isActive: z.preprocess((value) => value === undefined ? true : value === true || value === 'true', z.boolean()),
  })).max(100).default([]),
});

app.disable('x-powered-by');
app.set('trust proxy', config.trustProxyHops);
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: process.env.NODE_ENV === 'production' ? undefined : false,
}));
app.use(cors({
  origin: config.webOrigins,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-Requested-With'],
}));
app.use(requireSameOrigin);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/media', asyncRoute(async (req, res, next) => {
  let relativePath;
  try {
    relativePath = decodeURIComponent(req.path).replace(/\\/g, '/').replace(/^\/+/, '');
  } catch {
    throw new HttpError(404, 'Media file not found.');
  }
  const segments = relativePath.split('/');
  if (
    !['products', 'mern-uploads'].includes(segments[0]) ||
    segments.some((segment) => !segment || segment === '.' || segment === '..') ||
    !/\.(?:jpe?g|png|webp)$/i.test(relativePath)
  ) {
    throw new HttpError(404, 'Media file not found.');
  }
  const publicUrl = `/media/${relativePath}`;
  const [product, category, settings, order] = await Promise.all([
    Product.exists({ isActive: true, 'images.url': publicUrl }),
    Category.exists({ isActive: true, image: publicUrl }),
    StoreSettings.exists({ $or: [{ heroImage: publicUrl }, { logo: publicUrl }] }),
    Order.exists({ 'items.image': publicUrl }),
  ]);
  if (!product && !category && !settings && !order) throw new HttpError(404, 'Media file not found.');

  let mediaRoot;
  let realPath;
  try {
    mediaRoot = await fs.promises.realpath(config.legacyMediaDirectory);
    realPath = await fs.promises.realpath(path.resolve(mediaRoot, ...segments));
  } catch (error) {
    if (error.code === 'ENOENT') throw new HttpError(404, 'Media file not found.');
    throw error;
  }
  const resolvedRelativePath = path.relative(mediaRoot, realPath);
  if (resolvedRelativePath === '..' || resolvedRelativePath.startsWith(`..${path.sep}`) || path.isAbsolute(resolvedRelativePath)) {
    throw new HttpError(404, 'Media file not found.');
  }
  const stat = await fs.promises.stat(realPath);
  if (!stat.isFile()) throw new HttpError(404, 'Media file not found.');
  res.sendFile(realPath, { dotfiles: 'deny', maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0 }, (error) => {
    if (error) next(error);
  });
}));
app.use('/legacy-static', express.static(config.legacyStaticDirectory, {
  dotfiles: 'deny',
  fallthrough: false,
  index: false,
  maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0,
}));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Try again in 15 minutes.' },
});
const checkoutLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});
const productUploads = imageUpload.array('images', 8);

const asPublicUser = (user) => ({
  id: user.id,
  email: user.email,
  firstName: user.firstName,
  lastName: user.lastName,
  role: user.role,
  phone: user.phone,
  address: user.address,
  area: user.area,
  city: user.city,
  postalCode: user.postalCode,
});
const asProduct = (product) => {
  const item = product.toObject ? product.toObject() : product;
  return {
    ...item,
    id: String(item._id),
    productType: normalizeProductType(item.productType)
      || inferProductTypeFromCategory(item.category),
    category: item.category && typeof item.category === 'object'
      ? { id: String(item.category._id), name: item.category.name, slug: item.category.slug }
      : item.category,
    price: item.salePrice !== null && item.salePrice >= 0 && item.salePrice < item.regularPrice
      ? item.salePrice : item.regularPrice,
    inStock: item.stock > 0,
    primaryImage: item.images?.find((image) => image.isPrimary) || item.images?.[0] || null,
  };
};
const asOrder = (order) => {
  const item = order.toObject ? order.toObject() : order;
  return { ...item, id: String(item._id) };
};
const getSettings = async () => {
  let settings = await StoreSettings.findOne();
  if (!settings) settings = await StoreSettings.create({});
  return settings;
};
const slugify = (value) => value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 170) || 'item';
const effectivePrice = (product) => product.salePrice !== null && product.salePrice >= 0 && product.salePrice < product.regularPrice
  ? product.salePrice : product.regularPrice;

async function uniqueProductSlug(value, excludeId) {
  const base = slugify(value);
  let candidate = base;
  let suffix = 2;
  while (await Product.exists({ slug: candidate, ...(excludeId ? { _id: { $ne: excludeId } } : {}) })) {
    const tail = `-${suffix}`;
    candidate = `${base.slice(0, 170 - tail.length)}${tail}`;
    suffix += 1;
  }
  return candidate;
}

async function generateProductSku() {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const sku = `NFC-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    if (!await Product.exists({ sku })) return sku;
  }
  throw new HttpError(503, 'A unique product SKU could not be generated. Please try again.');
}

const generatedSeoTitle = (name) => `${name} | Nisar's Frame Collection`;
const generatedSeoDescription = (product) => product.shortDescription
  || product.fullDescription?.slice(0, 300)
  || `Shop ${product.name} from Nisar's Frame Collection.`;

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function assertProductPricing(data) {
  if (data.regularPrice !== undefined && data.salePrice !== undefined && data.salePrice !== null
    && data.salePrice >= data.regularPrice) {
    throw new HttpError(400, 'Sale price must be lower than the regular price.');
  }
}

async function findPublicCategories({ featuredOnly = false, select, limit } = {}) {
  const categoryIds = await Product.distinct('category', { isActive: true });
  const filter = { isActive: true, _id: { $in: categoryIds } };
  if (featuredOnly) filter.isFeatured = true;
  let query = Category.find(filter).sort({ ordering: 1, name: 1 });
  if (select) query = query.select(select);
  if (limit) query = query.limit(limit);
  return query.lean();
}

function productFallback(product) {
  const image = product.images?.find((item) => item.isPrimary) || product.images?.[0];
  const category = product.category;
  const price = effectivePrice(product);
  return `<main class="seo-fallback"><nav aria-label="Breadcrumb"><a href="/">Home</a>${category ? ` / <a href="/category/${encodeURIComponent(category.slug)}">${escapeHtml(category.name)}</a>` : ''}</nav><article><h1>${escapeHtml(product.name)}</h1>${image ? `<img src="${escapeHtml(image.url)}" alt="${escapeHtml(image.altText || product.name)}">` : ''}<p>${escapeHtml(product.shortDescription || product.fullDescription?.slice(0, 320) || '')}</p><p>SKU: ${escapeHtml(product.sku)}</p><p>Price: Rs. ${escapeHtml(price)}</p><p>${product.stock > 0 ? `${escapeHtml(product.stock)} in stock` : 'Currently unavailable'}</p><a href="/shop">Browse the collection</a></article></main>`;
}

function listingFallback(title, products, categories = []) {
  const categoryLinks = categories.map((category) =>
    `<li><a href="/category/${encodeURIComponent(category.slug)}">${escapeHtml(category.name)}</a></li>`,
  ).join('');
  const productLinks = products.map((product) =>
    `<li><a href="/product/${encodeURIComponent(product.slug)}">${escapeHtml(product.name)}</a></li>`,
  ).join('');
  return `<main class="seo-fallback"><h1>${escapeHtml(title)}</h1>${categoryLinks ? `<nav aria-label="Categories"><ul>${categoryLinks}</ul></nav>` : ''}<ul>${productLinks}</ul></main>`;
}

function homepageFallback({ settings, categories, homeCategories, products, home }) {
  const storeName = settings.storeName || "Nisar's Frame Collection";
  const featured = home.bestSellers.length ? home.bestSellers : home.featured;
  const displayCategories = homeCategories.length ? homeCategories : categories;
  const categoryCards = displayCategories.map((category, index) => {
    const sample = featured.find((item) => String(item.category?.id || item.category?._id) === String(category._id));
    const image = category.image || sample?.primaryImage?.url;
    return `<a class="category-card" href="/category/${encodeURIComponent(category.slug)}"><div class="category-image category-image-${index % 3}">${image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(category.name)}" loading="lazy">` : `<span>${escapeHtml(category.name)}</span>`}</div><span class="category-title">${escapeHtml(category.name)}<b>↗</b></span></a>`;
  }).join('');
  const productCards = featured.map((product) => {
    const image = product.primaryImage?.url;
    const categoryName = product.category?.name || '';
    const price = effectivePrice(product);
    const originalPrice = product.salePrice !== null && product.salePrice >= 0 && product.salePrice < product.regularPrice
      ? `<del>Rs. ${escapeHtml(product.regularPrice)}</del>` : '';
    return `<article class="product-card"><a class="product-card-image" href="/product/${encodeURIComponent(product.slug)}">${image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(product.primaryImage?.altText || product.name)}" loading="lazy">` : `<span class="image-fallback">Nisar's Frame Collection</span>`}${product.stock <= 0 ? '<span class="badge badge-out">Out of stock</span>' : ''}${product.isBestSeller ? '<span class="badge badge-dark">Best seller</span>' : ''}</a><div class="product-card-copy"><p class="eyebrow">${escapeHtml(categoryName || product.productType || '')}</p><h3><a href="/product/${encodeURIComponent(product.slug)}">${escapeHtml(product.name)}</a></h3><div class="product-price"><strong>Rs. ${escapeHtml(price)}</strong>${originalPrice}</div><p class="stock-copy">${product.stock > 0 ? `${escapeHtml(product.stock)} in stock` : 'Currently unavailable'}</p><a class="button button-dark button-wide" href="/product/${encodeURIComponent(product.slug)}">${product.stock > 0 ? 'View product' : 'Out of stock'} <span aria-hidden="true">+</span></a></div></article>`;
  }).join('');
  const productLinks = products.map((product) =>
    `<li><a href="/product/${encodeURIComponent(product.slug)}">${escapeHtml(product.name)}</a></li>`,
  ).join('');
  const whatsapp = String(settings.whatsapp || '').replace(/\D/g, '');
  const announcement = settings.isAnnouncementActive !== false
    ? `<div class="announcement"><span>${escapeHtml(settings.announcementText || 'Premium Frames & Mirrors — Delivered Across Pakistan')}</span>${settings.phone ? `<a href="tel:${escapeHtml(settings.phone.replace(/[^\d+]/g, ''))}">${escapeHtml(settings.phone)}</a>` : ''}${whatsapp ? `<a href="https://wa.me/${whatsapp}" target="_blank" rel="noreferrer">WhatsApp</a>` : ''}</div>`
    : '';
  const logo = settings.logo
    ? `<img src="${escapeHtml(settings.logo)}" alt="${escapeHtml(storeName)}">`
    : escapeHtml(storeName);
  const categoriesNav = categories.map((category) =>
    `<li><a href="/category/${encodeURIComponent(category.slug)}">${escapeHtml(category.name)}</a></li>`,
  ).join('');
  const heroImage = settings.heroImage || '/legacy-static/images/gallery-wall-hero.webp';
  const internalLink = (value, fallback) => typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')
    ? value : fallback;
  return `<div class="app-shell">${announcement}<header class="site-header"><button type="button" class="menu-toggle" aria-label="Toggle navigation">☰</button><a class="brand" href="/">${logo}</a><nav class="main-nav" aria-label="Main navigation"><a href="/">Home</a><a href="/shop">Shop all</a><a href="/frames">Frames</a><a href="/mirrors">Mirrors</a><a href="/clocks">Clocks</a><a href="/contact">Contact</a><details class="category-nav"><summary>Categories</summary><ul class="category-nav-menu">${categoriesNav}</ul></details><a href="/track-order">Track order</a></nav><form class="header-search" action="/shop"><label class="sr-only" for="header-search">Search products</label><input id="header-search" name="q" placeholder="Search the collection"><button type="submit" aria-label="Search">⌕</button></form><div class="header-actions"><a href="/account/login">Sign in</a><a class="cart-link" href="/cart">Bag <span>0</span></a></div></header><main><section class="editorial-hero"><div class="hero-copy"><p class="eyebrow">${escapeHtml(storeName)}</p><h1>${escapeHtml(settings.heroHeading || 'Timeless Frames.')}${settings.heroHeading?.includes('.') ? '' : '<em> Beautiful Spaces.</em>'}</h1><p>${escapeHtml(settings.heroSubheading || 'Discover handcrafted frames and elegant mirrors designed to bring character, warmth and sophistication to your home.')}</p><div class="hero-actions"><a class="button button-dark" href="${escapeHtml(internalLink(settings.heroButtonLink1, '/frames'))}">${escapeHtml(settings.heroButtonText1 || 'Explore collection')} <span>↗</span></a><a class="button button-outline" href="${escapeHtml(internalLink(settings.heroButtonLink2, '/mirrors'))}">${escapeHtml(settings.heroButtonText2 || 'Shop mirrors')} <span>↗</span></a></div><p class="hero-note">Picture frames · Islamic calligraphy frames · Decorative mirrors · Fancy wall clocks · Karachi, Pakistan</p></div><div class="hero-visual"><img src="${escapeHtml(heroImage)}" alt="A warm living room with a gallery wall of picture frames"><span>A room shaped by the details</span></div></section><section class="section-wrap"><div class="section-head"><div><p class="eyebrow">A thoughtful place to begin</p><h2>Find your perfect style</h2></div><a class="text-link" href="/shop">View all products ↗</a></div><div class="category-grid">${categoryCards}</div></section><section class="section-wrap featured-wrap"><div class="section-head"><div><p class="eyebrow">Selected from the collection</p><h2>Featured collection</h2></div><a class="text-link" href="/shop">Discover everything ↗</a></div><div class="product-grid">${productCards}</div></section><section class="editorial-split"><div class="split-image">${featured[0]?.primaryImage?.url ? `<img src="${escapeHtml(featured[0].primaryImage.url)}" alt="${escapeHtml(featured[0].name)}" loading="lazy">` : ''}</div><div class="split-copy"><p class="eyebrow">A brighter perspective</p><h2>Reflect your individual style</h2><p>Discover mirror shapes, finishes and sizes in the collection, and find a piece that feels right for your space.</p><a class="button button-dark" href="/mirrors">Shop mirrors ↗</a></div></section><section class="service-strip"><div><strong>Made for your home</strong><span>Picture and decorative frames, Islamic calligraphy frames, mirrors and wall clocks</span></div><div><strong>Cash on Delivery</strong><span>Pay in Pakistani Rupees when it arrives</span></div><div><strong>Custom framing enquiries</strong><span>Ask about picture-frame sizes or mirror dimensions</span><a href="/contact">Contact the workshop in Karachi ↗</a></div></section><nav class="homepage-product-links" aria-label="Explore products"><h2>Explore the collection</h2><ul>${productLinks}</ul></nav></main><footer class="site-footer"><div class="footer-inner"><div><a class="footer-brand" href="/">${escapeHtml(storeName)}</a><p>${escapeHtml(settings.tagline || 'Frame Your Moments. Reflect Your Style.')}</p></div><div><h2>Visit or contact</h2><p>${escapeHtml(settings.address || 'Karachi, Pakistan')}</p>${settings.phone ? `<a href="tel:${escapeHtml(settings.phone.replace(/[^\d+]/g, ''))}">${escapeHtml(settings.phone)}</a>` : ''}${settings.email ? `<a href="mailto:${escapeHtml(settings.email)}">${escapeHtml(settings.email)}</a>` : ''}</div><div><h2>Explore</h2><a href="/shop">Shop all</a><a href="/contact">Custom framing enquiries</a><a href="/track-order">Track an order</a><a href="/account/orders">Order history</a><a href="/admin/login">Staff sign in</a></div>${whatsapp ? `<a class="whatsapp-link" href="https://wa.me/${whatsapp}">Chat on WhatsApp ↗</a>` : ''}</div><div class="footer-bottom">© ${new Date().getFullYear()} ${escapeHtml(storeName)} · Cash on Delivery available across Pakistan</div></footer></div>`;
}

function baseSeoMetadata(pathname, { indexable = true, title = "Nisar's Frame Collection", description = "Explore handcrafted frames, gallery sets, and mirrors from Nisar's Frame Collection.", image = defaultSocialImage, type = 'website' } = {}) {
  return {
    title,
    description,
    canonical: indexingEnabled && indexable ? new URL(pathname, siteOrigin).href : '',
    publicUrl: new URL(pathname, siteOrigin).href,
    image: new URL(image, siteOrigin).href,
    type,
    robots: indexingEnabled && indexable ? 'index, follow' : 'noindex, nofollow',
  };
}

async function getSeoPage(req) {
  const pathname = req.path;
  const staticPages = {
    '/': HOMEPAGE_SEO,
    '/shop': { title: "Shop the Collection — Nisar's Frame Collection", description: 'Shop handcrafted picture frames, gallery sets, and mirrors from Nisar’s Frame Collection.' },
    '/frames': LANDING_PAGE_SEO.frames,
    '/mirrors': LANDING_PAGE_SEO.mirrors,
    '/clocks': LANDING_PAGE_SEO.clocks,
    '/contact': CONTACT_SEO,
    '/cart': { title: "Shopping Bag — Nisar's Frame Collection", description: 'Review the items in your shopping bag.' },
    '/checkout': { title: "Checkout — Nisar's Frame Collection", description: 'Complete your Cash on Delivery order.' },
    '/track-order': { title: "Track Your Order — Nisar's Frame Collection", description: 'Check the delivery status of an order.' },
    '/account/login': { title: "Sign In — Nisar's Frame Collection", description: 'Sign in to your Nisar’s Frame Collection account.' },
    '/account/register': { title: "Create an Account — Nisar's Frame Collection", description: 'Create a customer account.' },
    '/account/reset': { title: "Reset Password — Nisar's Frame Collection", description: 'Request or complete a password reset.' },
    '/account/orders': { title: "Your Orders — Nisar's Frame Collection", description: 'View your account order history.' },
    '/account/profile': { title: "Profile & Address — Nisar's Frame Collection", description: 'Manage your contact details and default delivery address.' },
    '/admin': { title: "Store Administration — Nisar's Frame Collection", description: 'Manage the Nisar’s Frame Collection storefront.' },
    '/admin/login': { title: "Administrator Sign In — Nisar's Frame Collection", description: 'Sign in to store administration.' },
  };
  const isTransient = /^\/(?:account|admin|cart|checkout|order|track-order)(?:\/|$)/.test(pathname);
  const queryFiltered = ['/shop', '/clocks'].includes(pathname) && Object.keys(req.query).length > 0;
  let metadata = baseSeoMetadata(pathname, {
    indexable: !isTransient && !queryFiltered && pathname !== '/search',
    ...(staticPages[pathname] || {}),
  });
  let fallbackHtml = '<main class="seo-fallback"><h1>Page not found</h1><a href="/shop">Explore the collection</a></main>';
  let status = 200;

  if (pathname === '/') {
    const [settingsDocument, categories, homeCategories, bestSellers, featured, products] = await Promise.all([
      StoreSettings.findOne().lean(),
      findPublicCategories(),
      findPublicCategories({ featuredOnly: true, limit: 9 }),
      Product.find({ isActive: true, isBestSeller: true }).populate('category', 'name slug').limit(4).lean(),
      Product.find({ isActive: true, isFeatured: true }).populate('category', 'name slug').limit(8).lean(),
      Product.find({ isActive: true }).sort({ isBestSeller: -1, isFeatured: -1, name: 1 }).limit(16).populate('category', 'name slug').lean(),
    ]);
    const settings = { ...new StoreSettings().toObject(), ...(settingsDocument || {}) };
    const home = {
      settings,
      categories: homeCategories,
      bestSellers: bestSellers.map(asProduct),
      featured: featured.map(asProduct),
      seoProducts: products.map(asProduct),
    };
    metadata = baseSeoMetadata(pathname, {
      ...HOMEPAGE_SEO,
      image: settings?.heroImage || defaultSocialImage,
    });
    metadata.structuredData = [
      {
        '@context': 'https://schema.org',
        '@type': 'Organization',
        name: settings?.storeName || "Nisar's Frame Collection",
        url: siteOrigin,
        logo: settings?.logo ? new URL(settings.logo, siteOrigin).href : defaultSocialImage,
      },
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: settings?.storeName || "Nisar's Frame Collection",
        url: siteOrigin,
        potentialAction: {
          '@type': 'SearchAction',
          target: `${siteOrigin}/shop?q={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
    ];
    metadata.bootstrapData = {
      settings: { ...settings, searchIndexingEnabled: indexingEnabled },
      categories,
      home,
    };
    fallbackHtml = homepageFallback({
      settings,
      categories,
      homeCategories,
      products,
      home: metadata.bootstrapData.home,
    });
  } else if (pathname === '/contact') {
    const settings = await StoreSettings.findOne().lean();
    const whatsapp = String(settings?.whatsapp || '').replace(/\D/g, '');
    const whatsappMessage = encodeURIComponent('Hello, I would like to ask about custom-size picture framing or mirror dimensions. My measurements are:');
    const contactLink = whatsapp
      ? `<a href="https://wa.me/${whatsapp}?text=${whatsappMessage}">Ask about custom framing on WhatsApp</a>`
      : '';
    fallbackHtml = `<main class="seo-fallback"><h1>Custom Picture Framing in Karachi</h1><p>Ask our workshop about custom-size picture framing or mirror dimensions. Share your measurements for a tailored estimate; listed products retain their own specifications.</p>${contactLink}</main>`;
  } else if (pathname === '/shop' || pathname === '/frames' || pathname === '/mirrors' || pathname === '/clocks' || pathname === '/search') {
    const filter = pathname === '/frames' ? { productType: 'FRAME' }
      : pathname === '/mirrors' ? { productType: 'MIRROR' }
        : pathname === '/clocks' ? { productType: 'CLOCK' } : {};
    const products = await Product.find({ ...filter, isActive: true }).sort({ isFeatured: -1, name: 1 })
      .select('name slug').limit(48).lean();
    const categories = await findPublicCategories({ select: 'name slug' });
    fallbackHtml = listingFallback(staticPages[pathname]?.title || 'Search the collection', products, categories);
  } else if (/^\/category\/[^/]+$/.test(pathname)) {
    let slug;
    try { slug = decodeURIComponent(pathname.slice('/category/'.length)); } catch { slug = null; }
    const category = slug ? await Category.findOne({ slug, isActive: true }).lean() : null;
    if (!category) {
      status = 404;
      metadata = baseSeoMetadata(pathname, { indexable: false, title: 'Category Not Found', description: 'This category could not be found.' });
    } else {
      const products = await Product.find({ category: category._id, isActive: true }).sort({ isFeatured: -1, name: 1 })
        .select('name slug').limit(48).lean();
      if (!products.length) {
        status = 404;
        metadata = baseSeoMetadata(pathname, { indexable: false, title: 'Category Not Found', description: 'This category has no active products.' });
        fallbackHtml = '<main class="seo-fallback"><h1>Category Not Available</h1><a href="/shop">Browse the collection</a></main>';
      } else {
        const seo = CATEGORY_SEO[category.slug];
        metadata = baseSeoMetadata(pathname, {
          title: seo?.title || category.seoTitle || `${category.name} — Nisar's Frame Collection`,
          description: seo?.description || category.seoDescription || category.description || `Browse ${category.name} from Nisar's Frame Collection.`,
        });
        fallbackHtml = `<main class="seo-fallback"><h1>${escapeHtml(category.name)}</h1><p>${escapeHtml(seo?.description || category.description)}</p><ul>${products.map((product) => `<li><a href="/product/${encodeURIComponent(product.slug)}">${escapeHtml(product.name)}</a></li>`).join('')}</ul></main>`;
      }
    }
  } else if (/^\/product\/[^/]+$/.test(pathname)) {
    let slug;
    try { slug = decodeURIComponent(pathname.slice('/product/'.length)); } catch { slug = null; }
    const product = slug ? await Product.findOne({ slug, isActive: true }).populate('category', 'name slug').lean() : null;
    if (!product) {
      status = 404;
      metadata = baseSeoMetadata(pathname, { indexable: false, title: 'Product Not Found', description: 'This product could not be found.' });
    } else {
      const seo = PRODUCT_SEO[product.slug];
      const productDescription = seo?.description || product.seoDescription || product.shortDescription || product.fullDescription?.slice(0, 320) || `Shop ${product.name} from Nisar's Frame Collection.`;
      const primaryImage = product.images?.find((image) => image.isPrimary) || product.images?.[0];
      const price = effectivePrice(product);
      metadata = baseSeoMetadata(pathname, {
        title: seo?.title || product.seoTitle || `${product.name} — Nisar's Frame Collection`,
        description: productDescription,
        image: primaryImage?.url || defaultSocialImage,
        type: 'product',
      });
      metadata.structuredData = {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: product.name,
        description: productDescription,
        sku: product.sku,
        category: product.category?.name,
        image: (product.images || []).map((image) => new URL(image.url, siteOrigin).href),
        offers: {
          '@type': 'Offer',
          url: metadata.publicUrl,
          priceCurrency: 'PKR',
          price: Number(price).toFixed(2),
          availability: product.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
          itemCondition: 'https://schema.org/NewCondition',
        },
      };
      fallbackHtml = productFallback(product);
    }
  } else if (/^\/order\/[^/]+$/.test(pathname) || pathname === '/admin' || pathname.startsWith('/admin/')) {
    fallbackHtml = '<main class="seo-fallback"><h1>Order or store account</h1><p>Continue in the interactive storefront.</p></main>';
  } else if (!staticPages[pathname]) {
    status = 404;
    metadata = baseSeoMetadata(pathname, { indexable: false, title: 'Page Not Found', description: 'This page could not be found.' });
  }

  return { metadata: { ...metadata, fallbackHtml }, status };
}

app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(buildRobotsTxt({ siteOrigin, indexingEnabled }));
});

app.get('/sitemap.xml', asyncRoute(async (req, res) => {
  const [categories, products] = indexingEnabled
    ? await Promise.all([
      findPublicCategories({ select: 'slug updatedAt' }),
      Product.find({ isActive: true }).select('slug updatedAt').lean(),
    ])
    : [[], []];
  res.type('application/xml').send(buildSitemapXml({ siteOrigin, categories, products, indexingEnabled }));
}));

app.get('/api/health', asyncRoute(async (req, res) => {
  let connected = mongoose.connection.readyState === 1;
  if (connected) {
    try {
      await mongoose.connection.db.admin().command({ ping: 1 });
    } catch {
      connected = false;
    }
  }
  res.status(connected ? 200 : 503).json({
    status: connected ? 'ok' : 'unavailable',
    database: connected ? 'connected' : 'disconnected',
    release: config.releaseId,
  });
}));

app.post('/api/auth/register', authLimiter, asyncRoute(async (req, res) => {
  const data = validate(registrationSchema, req.body);
  const existing = await User.exists({ email: data.email });
  if (existing) throw new HttpError(409, 'An account with that email already exists.');
  const user = await User.create({
    ...data,
    username: data.email,
    passwordHash: await hashPassword(data.password),
    role: 'customer',
  });
  issueSession(user, res);
  res.status(201).json({ user: asPublicUser(user) });
}));

app.post('/api/auth/login', authLimiter, asyncRoute(async (req, res) => {
  const data = validate(loginSchema, req.body);
  const user = await User.findOne({ email: data.email }).select('+passwordHash');
  if (!user || !user.isActive) throw new HttpError(401, 'Email or password is incorrect.');
  const { default: bcrypt } = await import('bcryptjs');
  const matches = await bcrypt.compare(data.password, user.passwordHash);
  if (!matches) throw new HttpError(401, 'Email or password is incorrect.');
  if (user.passwordResetRequired) {
    throw new HttpError(403, 'This migrated account must reset its password before signing in.');
  }
  issueSession(user, res);
  res.json({ user: asPublicUser(user) });
}));

app.post('/api/auth/logout', (req, res) => {
  clearSession(res);
  res.status(204).end();
});

app.get('/api/auth/me', optionalAuthenticate, (req, res) => res.json({ user: req.user ? asPublicUser(req.user) : null }));

app.post('/api/auth/password-reset/request', authLimiter, asyncRoute(async (req, res) => {
  const email = validate(emailSchema, req.body?.email);
  const user = await User.findOne({ email });
  if (user) {
    const token = crypto.randomBytes(32).toString('base64url');
    user.passwordResetTokenHash = crypto.createHash('sha256').update(token).digest('hex');
    user.passwordResetExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
    await user.save();
    try {
      await sendPasswordResetEmail(user, token);
    } catch (error) {
      user.passwordResetTokenHash = '';
      user.passwordResetExpiresAt = null;
      await user.save();
      throw error;
    }
  }
  res.json({ message: 'If that account exists, password reset instructions have been sent.' });
}));

app.post('/api/auth/password-reset/complete', authLimiter, asyncRoute(async (req, res) => {
  const data = validate(z.object({ token: z.string().min(32).max(128), password: passwordSchema }), req.body);
  const tokenHash = crypto.createHash('sha256').update(data.token).digest('hex');
  const user = await User.findOne({
    passwordResetTokenHash: tokenHash,
    passwordResetExpiresAt: { $gt: new Date() },
  }).select('+passwordResetTokenHash +passwordResetExpiresAt');
  if (!user) throw new HttpError(400, 'This password reset link is invalid or has expired.');
  user.passwordHash = await hashPassword(data.password);
  user.passwordResetRequired = false;
  user.passwordResetTokenHash = '';
  user.passwordResetExpiresAt = null;
  await user.save();
  issueSession(user, res);
  res.json({ user: asPublicUser(user) });
}));

app.get('/api/storefront/home', asyncRoute(async (req, res) => {
  const [settings, categories, bestSellers, featured] = await Promise.all([
    getSettings(),
    findPublicCategories({ featuredOnly: true, limit: 9 }),
    Product.find({ isActive: true, isBestSeller: true }).populate('category', 'name slug').limit(4).lean(),
    Product.find({ isActive: true, isFeatured: true }).populate('category', 'name slug').limit(8).lean(),
  ]);
  res.json({
    settings,
    categories,
    bestSellers: bestSellers.map(asProduct),
    featured: featured.map(asProduct),
  });
}));

app.get('/api/categories', asyncRoute(async (req, res) => {
  const isAdminQuery = req.query.admin === 'true' && req.user?.role === 'admin';
  const categories = isAdminQuery
    ? await Category.find().sort({ ordering: 1, name: 1 }).lean()
    : await findPublicCategories();
  res.json({ categories });
}));

app.get('/api/products', asyncRoute(async (req, res) => {
  const page = Math.max(1, Math.min(10000, Number.parseInt(req.query.page, 10) || 1));
  const limit = Math.max(1, Math.min(48, Number.parseInt(req.query.limit, 10) || 12));
  const filter = { isActive: true };
  const requestedType = String(req.query.type || '').trim().toUpperCase();
  if (['FRAME', 'MIRROR', 'CLOCK', 'DECOR'].includes(requestedType)) {
    const categories = await Category.find({ isActive: true }).select('_id name slug').lean();
    const classifiedCategories = categories.map((category) => ({ category, type: inferProductTypeFromCategory(category) }));
    const inferredCategoryIds = classifiedCategories
      .filter(({ type }) => type === requestedType)
      .map(({ category }) => category._id);
    const categoryClassifiedIds = classifiedCategories
      .filter(({ type }) => Boolean(type))
      .map(({ category }) => category._id);
    filter.$or = [
      ...(inferredCategoryIds.length ? [{ category: { $in: inferredCategoryIds } }] : []),
      { productType: { $regex: `^${requestedType}$`, $options: 'i' }, category: { $nin: categoryClassifiedIds } },
    ];
  }
  if (req.query.category) {
    const category = await Category.findOne({ slug: String(req.query.category), isActive: true }).select('_id');
    if (!category) return res.json({ products: [], total: 0, page, pages: 0 });
    filter.category = category._id;
  }
  if (req.query.shape) filter.shape = { $regex: `^${escapeRegex(String(req.query.shape).slice(0, 30))}$`, $options: 'i' };
  if (req.query.size) filter.size = { $regex: escapeRegex(String(req.query.size).slice(0, 100)), $options: 'i' };
  if (req.query.material) filter.material = { $regex: escapeRegex(String(req.query.material).slice(0, 100)), $options: 'i' };
  if (req.query.color) filter.color = { $regex: escapeRegex(String(req.query.color).slice(0, 80)), $options: 'i' };
  if (req.query.inStock === 'true') filter.stock = { $gt: 0 };
  const min = Number(req.query.minPrice);
  const max = Number(req.query.maxPrice);
  if (Number.isFinite(min) || Number.isFinite(max)) {
    const effectivePriceExpression = {
      $cond: [
        { $and: [{ $gte: ['$salePrice', 0] }, { $lt: ['$salePrice', '$regularPrice'] }] },
        '$salePrice',
        '$regularPrice',
      ],
    };
    const priceConditions = [];
    if (Number.isFinite(min) && min >= 0) priceConditions.push({ $gte: [effectivePriceExpression, min] });
    if (Number.isFinite(max) && max >= 0) priceConditions.push({ $lte: [effectivePriceExpression, max] });
    filter.$expr = { $and: priceConditions };
  }
  const search = String(req.query.q || '').trim().slice(0, 100);
  const escapedSearch = escapeRegex(search);
  const searchCategories = search
    ? await Category.find({ isActive: true, $or: [
      { name: { $regex: escapedSearch, $options: 'i' } },
      { slug: { $regex: escapedSearch, $options: 'i' } },
      { description: { $regex: escapedSearch, $options: 'i' } },
    ] }).select('_id').lean()
    : [];
  const searchClause = search ? {
    $or: [
      ...['name', 'sku', 'shortDescription', 'fullDescription', 'material', 'color', 'size', 'shape', 'photoSize', 'frameWidth', 'orientation', 'diameter', 'mountingInfo', 'keywords'].map((field) => ({ [field]: { $regex: escapedSearch, $options: 'i' } })),
      ...(searchCategories.length ? [{ category: { $in: searchCategories.map((category) => category._id) } }] : []),
    ],
  } : null;
  const combinedFilter = searchClause ? { $and: [filter, searchClause] } : filter;
  const sortMap = {
    featured: { isFeatured: -1, createdAt: -1 },
    newest: { createdAt: -1 },
    popular: { isBestSeller: -1, createdAt: -1 },
  };
  const priceDirection = req.query.sort === 'priceLow' ? 1 : req.query.sort === 'priceHigh' ? -1 : null;
  const [total, products] = await Promise.all([
    Product.countDocuments(combinedFilter),
    priceDirection
      ? Product.aggregate([
        { $match: combinedFilter },
        { $addFields: { currentPrice: { $cond: [{ $and: [{ $gte: ['$salePrice', 0] }, { $lt: ['$salePrice', '$regularPrice'] }] }, '$salePrice', '$regularPrice'] } } },
        { $sort: { currentPrice: priceDirection, _id: 1 } },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        { $lookup: { from: Category.collection.name, localField: 'category', foreignField: '_id', as: 'categoryData' } },
        { $unwind: { path: '$categoryData', preserveNullAndEmptyArrays: true } },
        { $addFields: { category: '$categoryData' } },
        { $project: { categoryData: 0 } },
      ])
      : Product.find(combinedFilter).populate('category', 'name slug')
        .sort(sortMap[req.query.sort] || sortMap.featured)
        .skip((page - 1) * limit).limit(limit).lean(),
  ]);
  res.json({ products: products.map(asProduct), total, page, pages: Math.ceil(total / limit) });
}));

app.get('/api/products/:slug', asyncRoute(async (req, res) => {
  const product = await Product.findOne({ slug: req.params.slug, isActive: true }).populate('category', 'name slug');
  if (!product) throw new HttpError(404, 'Product not found.');
  const related = await Product.find({
    _id: { $ne: product._id },
    category: product.category._id,
    isActive: true,
  }).populate('category', 'name slug').limit(4).lean();
  res.json({ product: asProduct(product), related: related.map(asProduct) });
}));

app.get('/api/settings/public', asyncRoute(async (req, res) => {
  const settings = await getSettings();
  res.json({
    settings: settings.toObject(),
    categories: await findPublicCategories({ select: 'name slug' }),
    searchIndexingEnabled: process.env.SEARCH_INDEXING_ENABLED === 'true',
  });
}));

app.post('/api/orders', checkoutLimiter, optionalAuthenticate, asyncRoute(async (req, res) => {
  const data = validate(checkoutSchema, req.body);
  const existingOrder = await Order.findOne({ checkoutToken: data.checkoutToken });
  if (existingOrder) return res.status(200).json({ order: asOrder(existingOrder) });
  const settings = await getSettings();
  if (!settings.isShippingEnabled) throw new HttpError(400, 'Shipping is currently unavailable. Please contact the shop.');
  const quantities = new Map();
  for (const item of data.items) quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.quantity);
  const productIds = [...quantities.keys()];
  const products = await Product.find({ _id: { $in: productIds }, isActive: true }).populate('category', 'name slug');
  if (products.length !== productIds.length) throw new HttpError(400, 'One or more cart products are no longer available.');
  const productMap = new Map(products.map((product) => [String(product._id), product]));
  const lines = [...quantities].map(([id, quantity]) => {
    const product = productMap.get(id);
    if (product.stock < quantity) throw new HttpError(409, `${product.name} has only ${product.stock} left in stock.`);
    const unitPrice = effectivePrice(product);
    return {
      product,
      quantity,
      unitPrice,
      lineTotal: Number((unitPrice * quantity).toFixed(2)),
    };
  });
  const subtotal = Number(lines.reduce((sum, line) => sum + line.lineTotal, 0).toFixed(2));
  const cityRate = settings.cityRates.find((rate) => rate.isActive && rate.city.toLowerCase() === data.city.toLowerCase());
  const baseDeliveryFee = cityRate?.fee ?? settings.deliveryFee;
  const deliveryFee = subtotal >= settings.freeDeliveryThreshold ? 0 : baseDeliveryFee;
  const estimatedDays = cityRate?.estimatedDays || settings.estimatedDeliveryDays;
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    for (const line of lines) {
      const updated = await Product.findOneAndUpdate(
        { _id: line.product._id, isActive: true, stock: { $gte: line.quantity } },
        { $inc: { stock: -line.quantity } },
        { returnDocument: 'after', session },
      );
      if (!updated) throw new HttpError(409, `${line.product.name} stock changed. Please update your cart and try again.`);
    }
    const user = req.user || null;
    const orderNumber = `NFC-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const [order] = await Order.create([{
      orderNumber,
      checkoutToken: data.checkoutToken,
      customer: user?._id || null,
      fullName: data.fullName,
      phone: data.phone,
      email: data.email,
      addressLine: data.addressLine,
      area: data.area,
      city: data.city,
      postalCode: data.postalCode,
      deliveryNotes: data.deliveryNotes,
      estimatedDeliveryDays: estimatedDays,
      subtotal,
      deliveryFee,
      grandTotal: Number((subtotal + deliveryFee).toFixed(2)),
      items: lines.map(({ product, quantity, unitPrice, lineTotal }) => ({
        product: product._id,
        productLegacyId: product.legacyId,
        productName: product.name,
        sku: product.sku,
        unitPrice,
        quantity,
        lineTotal,
        image: product.images.find((image) => image.isPrimary)?.url || product.images[0]?.url || '',
      })),
      statusHistory: [{ status: 'PENDING', comment: 'Order placed by customer.' }],
    }], { session });
    await session.commitTransaction();
    res.status(201).json({ order: asOrder(order) });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    if (error.code === 11000) {
      const duplicate = await Order.findOne({ checkoutToken: data.checkoutToken });
      if (duplicate) return res.status(200).json({ order: asOrder(duplicate) });
    }
    throw error;
  } finally {
    await session.endSession();
  }
}));

app.get('/api/orders/:orderNumber/track', asyncRoute(async (req, res) => {
  const contact = String(req.query.contact || '').trim().toLowerCase();
  if (contact.length < 7 || contact.length > 254) throw new HttpError(400, 'Enter the phone number or email used at checkout.');
  const order = await Order.findOne({
    orderNumber: req.params.orderNumber,
    $or: [{ email: contact }, { phone: String(req.query.contact).trim() }],
  });
  if (!order) throw new HttpError(404, 'No matching order was found for those details.');
  res.json({ order: asOrder(order) });
}));

app.get('/api/account/orders', authenticate, asyncRoute(async (req, res) => {
  const orders = await Order.find({ customer: req.user._id }).sort({ createdAt: -1 }).limit(100).lean();
  res.json({ orders: orders.map(asOrder) });
}));

app.get('/api/account/orders/:orderNumber', authenticate, asyncRoute(async (req, res) => {
  const order = await Order.findOne({ orderNumber: req.params.orderNumber, customer: req.user._id });
  if (!order) throw new HttpError(404, 'Order not found.');
  res.json({ order: asOrder(order) });
}));

app.get('/api/account/profile', authenticate, (req, res) => {
  res.json({ user: asPublicUser(req.user) });
});

app.put('/api/account/profile', authenticate, asyncRoute(async (req, res) => {
  const data = validate(customerProfileSchema, req.body);
  const user = await User.findOneAndUpdate(
    { _id: req.user._id, role: 'customer' },
    data,
    { returnDocument: 'after', runValidators: true },
  );
  if (!user) throw new HttpError(404, 'Customer profile not found.');
  res.json({ user: asPublicUser(user) });
}));

app.get('/api/admin/summary', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [products, categories, customers, ordersToday, pendingOrders, revenue, lowStock, recentOrders, statusesCount] = await Promise.all([
    Product.countDocuments({ isActive: true }),
    Category.countDocuments({ isActive: true }),
    User.countDocuments({ role: 'customer' }),
    Order.countDocuments({ createdAt: { $gte: today } }),
    Order.countDocuments({ status: 'PENDING' }),
    Order.aggregate([{ $match: { status: { $ne: 'CANCELLED' } } }, { $group: { _id: null, total: { $sum: '$grandTotal' } } }]),
    Product.countDocuments({ isActive: true, $expr: { $lte: ['$stock', '$lowStockThreshold'] } }),
    Order.find().sort({ createdAt: -1 }).limit(8).lean(),
    Order.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);
  res.json({
    products, categories, customers, ordersToday, pendingOrders,
    revenue: revenue[0]?.total || 0, lowStock,
    recentOrders: recentOrders.map(asOrder),
    statuses: Object.fromEntries(statusesCount.map((item) => [item._id, item.count])),
  });
}));

app.get('/api/admin/products', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
  const filter = {};
  if (req.query.status === 'active') filter.isActive = true;
  else if (req.query.status === 'archived') filter.isActive = false;
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (q) filter.$or = [
    { name: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } },
    { sku: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } },
  ];
  const [total, products] = await Promise.all([
    Product.countDocuments(filter),
    Product.find(filter).populate('category', 'name slug').sort({ updatedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
  ]);
  res.json({ products: products.map(asProduct), total, page });
}));

app.get('/api/admin/products/:id', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const product = await Product.findById(req.params.id).populate('category', 'name slug');
  if (!product) throw new HttpError(404, 'Product not found.');
  res.json({ product: asProduct(product) });
}));

app.post('/api/admin/products', authenticate, requireAdmin, productUploads, asyncRoute(async (req, res) => {
  await verifyUploadedImages(req.files);
  try {
    const data = validate(productSchema, req.body);
    assertProductPricing(data);
    const category = await Category.findById(data.category);
    if (!category) throw new HttpError(400, 'Choose an existing category.');
    const mappedType = inferProductTypeFromCategory(category);
    if (data.productType && mappedType && data.productType !== mappedType) {
      throw new HttpError(400, `Product type ${data.productType} conflicts with category ${category.name}.`);
    }
    const slug = await uniqueProductSlug(data.slug || data.name);
    const sku = data.sku || await generateProductSku();
    const images = (req.files || []).map((file, index) => ({
      url: `/media/mern-uploads/${file.filename}`,
      altText: `${data.name} - Nisar's Frame Collection`,
      isPrimary: index === 0,
      ordering: index,
    }));
    const seoTitle = data.seoTitle.trim() || generatedSeoTitle(data.name);
    const seoDescription = data.seoDescription.trim() || generatedSeoDescription(data);
    const product = await Product.create({
      ...data,
      productType: data.productType || inferProductTypeFromCategory(category),
      sku, slug, seoTitle, seoDescription, category: category._id, images,
    });
    await product.populate('category', 'name slug');
    res.status(201).json({ product: asProduct(product) });
  } catch (error) {
    await Promise.all((req.files || []).map((file) => removeUploadedFile(`/media/mern-uploads/${file.filename}`)));
    if (error.code === 11000) throw new HttpError(409, 'Product name, slug, or SKU is already in use.');
    throw error;
  }
}));

async function updateProduct(req, res, partial) {
  await verifyUploadedImages(req.files);
  const product = await Product.findById(req.params.id);
  if (!product) throw new HttpError(404, 'Product not found.');
  try {
    const data = validate(partial ? productUpdateSchema : productSchema, req.body);
    const category = data.category === undefined ? null : await Category.findById(data.category);
    if (data.category !== undefined && !category) throw new HttpError(400, 'Choose an existing category.');
    const effectiveCategory = category || await Category.findById(product.category);
    assertProductPricing({
      regularPrice: data.regularPrice ?? product.regularPrice,
      salePrice: data.salePrice !== undefined ? data.salePrice : product.salePrice,
    });
    const newImages = (req.files || []).map((file, index) => ({
      url: `/media/mern-uploads/${file.filename}`,
      altText: `${data.name || product.name} - Nisar's Frame Collection`,
      isPrimary: product.images.length === 0 && index === 0,
      ordering: product.images.length + index,
    }));
    const update = { ...data };
    delete update.slug;
    delete update.sku;
    if (data.slug) update.slug = await uniqueProductSlug(data.slug, product._id);
    if (data.sku) update.sku = data.sku;
    if (category) update.category = category._id;
    const mappedType = inferProductTypeFromCategory(effectiveCategory);
    const categoryChanged = Boolean(category && !category._id.equals(product.category));
    const typeWasProvided = Object.hasOwn(req.body, 'productType');
    const existingType = normalizeProductType(product.productType);
    let resolvedType = typeWasProvided ? data.productType : existingType;
    if (mappedType && categoryChanged && !typeWasProvided) resolvedType = mappedType;
    if (!resolvedType) resolvedType = mappedType;
    if (resolvedType && mappedType && resolvedType !== mappedType) {
      throw new HttpError(400, `Product type ${resolvedType} conflicts with category ${effectiveCategory.name}.`);
    }
    update.productType = resolvedType;
    if (data.seoTitle !== undefined) update.seoTitle = data.seoTitle.trim() || generatedSeoTitle(data.name || product.name);
    else if (data.name && product.seoTitle === generatedSeoTitle(product.name)) update.seoTitle = generatedSeoTitle(data.name);
    if (data.seoDescription !== undefined) {
      update.seoDescription = data.seoDescription.trim() || generatedSeoDescription({ ...product.toObject(), ...data });
    } else if (data.name && product.seoDescription === generatedSeoDescription(product.toObject())) {
      update.seoDescription = generatedSeoDescription({ ...product.toObject(), ...data });
    }
    Object.assign(product, update);
    product.images.push(...newImages);
    if (!product.images.some((image) => image.isPrimary) && product.images.length) product.images[0].isPrimary = true;
    await product.save();
    await product.populate('category', 'name slug');
    res.json({ product: asProduct(product) });
  } catch (error) {
    await Promise.all((req.files || []).map((file) => removeUploadedFile(`/media/mern-uploads/${file.filename}`)));
    if (error.code === 11000) throw new HttpError(409, 'Product name, slug, or SKU is already in use.');
    throw error;
  }
}

app.put('/api/admin/products/:id', authenticate, requireAdmin, productUploads, asyncRoute((req, res) => updateProduct(req, res, false)));
app.patch('/api/admin/products/:id', authenticate, requireAdmin, productUploads, asyncRoute((req, res) => updateProduct(req, res, true)));

app.delete('/api/admin/products/:id', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const product = await Product.findByIdAndUpdate(req.params.id, { isActive: false }, { returnDocument: 'after' });
  if (!product) throw new HttpError(404, 'Product not found.');
  res.json({ product: asProduct(product), message: 'Product archived from the shop; historical orders and image files are preserved.' });
}));

app.delete('/api/admin/products/:id/images/:imageId', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) throw new HttpError(404, 'Product not found.');
  const image = product.images.id(req.params.imageId);
  if (!image) throw new HttpError(404, 'Product image not found.');
  const wasPrimary = image.isPrimary;
  image.deleteOne();
  if (wasPrimary && product.images.length) product.images[0].isPrimary = true;
  await product.save();
  await product.populate('category', 'name slug');
  res.json({ product: asProduct(product), message: 'Image removed from this product; its file has been retained for historical references.' });
}));

app.get('/api/admin/categories', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const categories = await Category.find().sort({ ordering: 1, name: 1 }).lean();
  res.json({ categories });
}));

app.post('/api/admin/categories', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const data = validate(categorySchema, req.body);
  try {
    const category = await Category.create({ ...data, slug: data.slug || slugify(data.name) });
    res.status(201).json({ category });
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'Category name or slug is already in use.');
    throw error;
  }
}));

app.put('/api/admin/categories/:id', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const data = validate(categorySchema, req.body);
  try {
    const category = await Category.findByIdAndUpdate(req.params.id, { ...data, slug: data.slug || slugify(data.name) }, { returnDocument: 'after', runValidators: true });
    if (!category) throw new HttpError(404, 'Category not found.');
    res.json({ category });
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'Category name or slug is already in use.');
    throw error;
  }
}));

app.delete('/api/admin/categories/:id', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const category = await Category.findById(req.params.id);
  if (!category) throw new HttpError(404, 'Category not found.');
  if (await Product.exists({ category: category._id })) throw new HttpError(409, 'Reassign or remove this category’s products before deleting it.');
  await category.deleteOne();
  res.status(204).end();
}));

app.get('/api/admin/orders', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const filter = {};
  if (statuses.includes(req.query.status)) filter.status = req.query.status;
  const search = String(req.query.q || '').trim().slice(0, 100);
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { orderNumber: { $regex: escaped, $options: 'i' } },
      { fullName: { $regex: escaped, $options: 'i' } },
      { phone: { $regex: escaped, $options: 'i' } },
      { email: { $regex: escaped, $options: 'i' } },
    ];
  }
  const orders = await Order.find(filter).sort({ createdAt: -1 }).limit(200).lean();
  res.json({ orders: orders.map(asOrder), statuses });
}));

app.patch('/api/admin/orders/:id', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const data = validate(z.object({
    status: z.enum(statuses),
    adminNotes: z.string().max(5000).default(''),
  }), req.body);
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const order = await Order.findById(req.params.id).session(session);
    if (!order) throw new HttpError(404, 'Order not found.');
    const oldStatus = order.status;
    if (oldStatus === 'CANCELLED' && data.status !== 'CANCELLED') {
      throw new HttpError(409, 'Cancelled orders cannot be reopened; create a replacement order instead.');
    }
    if (data.status === 'CANCELLED' && oldStatus !== 'CANCELLED') {
      for (const item of order.items) {
        if (item.product) await Product.updateOne({ _id: item.product }, { $inc: { stock: item.quantity } }, { session });
      }
    }
    order.status = data.status;
    order.adminNotes = data.adminNotes;
    if (oldStatus !== data.status) order.statusHistory.push({ status: data.status, comment: `Status changed from ${oldStatus} to ${data.status}.`, actor: req.user._id });
    await order.save({ session });
    await session.commitTransaction();
    res.json({ order: asOrder(order) });
  } catch (error) {
    if (session.inTransaction()) await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }
}));

app.get('/api/admin/customers', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const customers = await User.find({ role: 'customer' }).select('-passwordHash -passwordResetTokenHash -passwordResetExpiresAt').sort({ createdAt: -1 }).limit(500).lean();
  const stats = await Order.aggregate([
    { $match: { customer: { $in: customers.map((customer) => customer._id) }, status: { $ne: 'CANCELLED' } } },
    { $group: { _id: '$customer', orders: { $sum: 1 }, spent: { $sum: '$grandTotal' } } },
  ]);
  const statMap = new Map(stats.map((item) => [String(item._id), item]));
  res.json({
    customers: customers.map((customer) => ({
      ...customer,
      id: String(customer._id),
      orders: statMap.get(String(customer._id))?.orders || 0,
      spent: statMap.get(String(customer._id))?.spent || 0,
    })),
  });
}));

app.patch('/api/admin/customers/:id', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const data = validate(z.object({ isActive: z.boolean() }), req.body);
  const customer = await User.findOneAndUpdate({ _id: req.params.id, role: 'customer' }, data, { returnDocument: 'after' })
    .select('-passwordHash -passwordResetTokenHash -passwordResetExpiresAt');
  if (!customer) throw new HttpError(404, 'Customer not found.');
  res.json({ customer: asPublicUser(customer), isActive: customer.isActive });
}));

app.get('/api/admin/settings', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  res.json({ settings: await getSettings() });
}));

app.put('/api/admin/settings', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const data = validate(settingsSchema, req.body);
  const settings = await StoreSettings.findOneAndUpdate({}, data, { upsert: true, returnDocument: 'after', runValidators: true });
  res.json({ settings });
}));

app.get('/api/admin/inventory', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const products = await Product.find().populate('category', 'name').sort({ stock: 1, name: 1 }).lean();
  res.json({ products: products.map(asProduct) });
}));

app.patch('/api/admin/inventory/:id', authenticate, requireAdmin, asyncRoute(async (req, res) => {
  const data = validate(z.object({ stock: z.coerce.number().int().min(0).max(100000) }), req.body);
  const product = await Product.findByIdAndUpdate(req.params.id, { stock: data.stock }, { returnDocument: 'after' }).populate('category', 'name slug');
  if (!product) throw new HttpError(404, 'Product not found.');
  res.json({ product: asProduct(product) });
}));

app.use('/api', (req, res, next) => next(new HttpError(404, 'API endpoint not found.')));

if (process.env.NODE_ENV === 'production' && fs.existsSync(config.frontendDirectory)) {
  app.use(express.static(config.frontendDirectory, { index: false }));
  app.get('/{*path}', asyncRoute(async (req, res, next) => {
    if (path.extname(req.path) || (!req.accepts('html') && req.get('accept') !== '*/*')) return next();
    const { metadata, status } = await getSeoPage(req);
    const indexHtml = await fs.promises.readFile(path.join(config.frontendDirectory, 'index.html'), 'utf8');
    res.set('X-Robots-Tag', metadata.robots);
    res.status(status).type('html').send(renderSeoDocument(indexHtml, metadata));
  }));
}

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof SyntaxError && 'body' in error) {
    return res.status(400).json({ error: 'Request body must be valid JSON.' });
  }
  if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
  if (error.name === 'ValidationError') return res.status(400).json({ error: error.message });
  if (error.name === 'CastError') return res.status(400).json({ error: 'Invalid identifier.' });
  if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Each image must be 8 MB or smaller.' });
  if (error.code === 'LIMIT_FIELD_VALUE') return res.status(413).json({ error: 'A product text field exceeds the 16 KB limit.' });
  if (error.code === 'LIMIT_FIELD_COUNT') return res.status(400).json({ error: 'The product form contains too many fields.' });
  if (error.code === 'LIMIT_FIELD_KEY') return res.status(400).json({ error: 'The product form contains an invalid field name.' });
  if (error.code === 'LIMIT_PART_COUNT') return res.status(400).json({ error: 'The upload contains too many fields or images.' });
  if (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ error: 'Upload up to 8 images using the images field.' });
  }
  if (error.status === 404) return res.status(404).json({ error: error.message || 'Resource not found.' });
  console.error('Unhandled API error:', error);
  res.status(500).json({ error: 'The request could not be completed. Please try again.' });
});

export default app;
