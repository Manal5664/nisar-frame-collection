import mongoose from 'mongoose';

const { Schema } = mongoose;

const imageSchema = new Schema({
  url: { type: String, required: true },
  altText: { type: String, default: '' },
  isPrimary: { type: Boolean, default: false },
  ordering: { type: Number, default: 0 },
  legacyId: { type: Number, default: null },
}, { _id: true });

const categorySchema = new Schema({
  legacyId: { type: Number, unique: true, sparse: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 150 },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  description: { type: String, default: '' },
  image: { type: String, default: '' },
  isFeatured: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
  ordering: { type: Number, default: 0 },
  seoTitle: { type: String, default: '' },
  seoDescription: { type: String, default: '' },
}, { timestamps: true });

const productSchema = new Schema({
  legacyId: { type: Number, unique: true, sparse: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 255 },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  sku: { type: String, required: true, unique: true, trim: true, maxlength: 64 },
  productType: { type: String, enum: ['FRAME', 'MIRROR', 'CLOCK', 'DECOR'], default: undefined, index: true },
  category: { type: Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
  shortDescription: { type: String, default: '', maxlength: 400 },
  fullDescription: { type: String, default: '' },
  keywords: { type: [{ type: String, trim: true, maxlength: 80 }], default: [] },
  regularPrice: { type: Number, min: 0, required: true },
  salePrice: { type: Number, min: 0, default: null },
  material: { type: String, default: '' },
  color: { type: String, default: '' },
  size: { type: String, default: '' },
  shape: { type: String, default: '' },
  width: { type: String, default: '' },
  height: { type: String, default: '' },
  depth: { type: String, default: '' },
  photoSize: { type: String, default: '' },
  frameWidth: { type: String, default: '' },
  orientation: { type: String, default: '' },
  diameter: { type: String, default: '' },
  mountingInfo: { type: String, default: '' },
  careInstructions: { type: String, default: '' },
  stock: { type: Number, min: 0, max: 100000, default: 0, index: true },
  lowStockThreshold: { type: Number, min: 0, max: 100000, default: 3 },
  isFeatured: { type: Boolean, default: false, index: true },
  isBestSeller: { type: Boolean, default: false },
  isNewArrival: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true, index: true },
  seoTitle: { type: String, default: '' },
  seoDescription: { type: String, default: '' },
  images: { type: [imageSchema], default: [] },
}, { timestamps: true });

productSchema.index({ name: 'text', sku: 'text', shortDescription: 'text', fullDescription: 'text', material: 'text' });
productSchema.index({ category: 1, isActive: 1 });

const userSchema = new Schema({
  legacyId: { type: Number, unique: true, sparse: true, index: true },
  username: { type: String, trim: true, maxlength: 150, default: '' },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  firstName: { type: String, default: '', maxlength: 150 },
  lastName: { type: String, default: '', maxlength: 150 },
  phone: { type: String, default: '', maxlength: 40 },
  address: { type: String, default: '' },
  area: { type: String, default: '' },
  city: { type: String, default: '' },
  postalCode: { type: String, default: '' },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['customer', 'admin'], default: 'customer', index: true },
  isActive: { type: Boolean, default: true },
  passwordResetRequired: { type: Boolean, default: false },
  passwordResetTokenHash: { type: String, select: false, default: '' },
  passwordResetExpiresAt: { type: Date, select: false, default: null },
}, { timestamps: true });

const orderItemSchema = new Schema({
  product: { type: Schema.Types.ObjectId, ref: 'Product', default: null },
  productLegacyId: { type: Number, default: null },
  productName: { type: String, required: true },
  sku: { type: String, default: '' },
  unitPrice: { type: Number, min: 0, required: true },
  quantity: { type: Number, min: 1, required: true },
  lineTotal: { type: Number, min: 0, required: true },
  image: { type: String, default: '' },
}, { _id: false });

const orderHistorySchema = new Schema({
  status: { type: String, required: true },
  comment: { type: String, default: '' },
  actor: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  createdAt: { type: Date, default: Date.now },
}, { _id: false });

const orderSchema = new Schema({
  legacyId: { type: Number, unique: true, sparse: true, index: true },
  orderNumber: { type: String, required: true, unique: true, index: true },
  checkoutToken: { type: String, default: '' },
  customer: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  customerLegacyId: { type: Number, default: null },
  fullName: { type: String, required: true },
  phone: { type: String, required: true, index: true },
  email: { type: String, required: true, lowercase: true, trim: true, index: true },
  addressLine: { type: String, required: true },
  area: { type: String, default: '' },
  city: { type: String, default: 'Karachi' },
  postalCode: { type: String, default: '' },
  deliveryNotes: { type: String, default: '' },
  estimatedDeliveryDays: { type: String, default: '3 to 5 working days' },
  paymentMethod: { type: String, default: 'COD' },
  subtotal: { type: Number, min: 0, required: true },
  deliveryFee: { type: Number, min: 0, default: 0 },
  grandTotal: { type: Number, min: 0, required: true },
  status: {
    type: String,
    enum: ['PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED'],
    default: 'PENDING',
    index: true,
  },
  adminNotes: { type: String, default: '' },
  items: { type: [orderItemSchema], default: [] },
  statusHistory: { type: [orderHistorySchema], default: [] },
}, { timestamps: true });

orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index(
  { checkoutToken: 1 },
  { unique: true, partialFilterExpression: { checkoutToken: { $gt: '' } } },
);

const settingsSchema = new Schema({
  legacyId: { type: Number, unique: true, sparse: true },
  storeName: { type: String, default: "Nisar's Frame Collection" },
  tagline: { type: String, default: 'Frame Your Moments. Reflect Your Style.' },
  logo: { type: String, default: '' },
  phone: { type: String, default: '+92 3012581283' },
  whatsapp: { type: String, default: '+92 3012581283' },
  email: { type: String, default: '' },
  address: { type: String, default: '' },
  businessHours: { type: String, default: '' },
  instagram: { type: String, default: '' },
  facebook: { type: String, default: '' },
  announcementText: { type: String, default: 'Premium Frames & Mirrors — Delivered Across Pakistan' },
  isAnnouncementActive: { type: Boolean, default: true },
  isShippingEnabled: { type: Boolean, default: true },
  deliveryFee: { type: Number, min: 0, default: 250 },
  freeDeliveryThreshold: { type: Number, min: 0, default: 5000 },
  estimatedDeliveryDays: { type: String, default: '3 to 5 working days' },
  heroHeading: { type: String, default: 'Frame Your Moments. Reflect Your Style.' },
  heroSubheading: { type: String, default: 'Beautifully crafted frames and mirrors designed to transform your walls and preserve what matters.' },
  heroButtonText1: { type: String, default: 'SHOP FRAMES' },
  heroButtonLink1: { type: String, default: '/frames' },
  heroButtonText2: { type: String, default: 'SHOP MIRRORS' },
  heroButtonLink2: { type: String, default: '/mirrors' },
  heroImage: { type: String, default: '' },
  cityRates: { type: [{ city: String, fee: Number, estimatedDays: String, isActive: Boolean }], default: [] },
}, { timestamps: true });

export const Category = mongoose.model('Category', categorySchema);
export const Product = mongoose.model('Product', productSchema);
export const User = mongoose.model('User', userSchema);
export const Order = mongoose.model('Order', orderSchema);
export const StoreSettings = mongoose.model('StoreSettings', settingsSchema);
