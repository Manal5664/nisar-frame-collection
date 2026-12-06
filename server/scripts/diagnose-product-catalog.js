import mongoose from 'mongoose';
import '../src/config.js';
import { Category, Product } from '../src/models.js';
import { inferProductTypeFromCategory, normalizeProductType } from '../../frontend/src/catalog-taxonomy.js';

const uri = process.env.MONGO_URI;
if (!uri || !/^mongodb(?:\+srv)?:\/\//i.test(uri)) {
  console.error('Set MONGO_URI to the catalog database to run this read-only diagnostic.');
  process.exitCode = 2;
} else {
  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 10000,
      readPreference: 'secondaryPreferred',
      autoIndex: false,
      autoCreate: false,
    });
    const categories = await Category.find().select('_id name slug isActive').lean();
    const categoryById = new Map(categories.map((category) => [String(category._id), category]));
    const products = await Product.find().select('_id legacyId name sku productType category isActive').lean();
    const findings = [];

    for (const product of products) {
      const category = categoryById.get(String(product.category));
      const rawType = product.productType;
      const normalizedType = normalizeProductType(rawType);
      const mappedType = inferProductTypeFromCategory(category);
      const issues = [];
      if (!Object.hasOwn(product, 'productType')) issues.push('productType missing');
      else if (rawType === null) issues.push('productType null');
      else if (typeof rawType === 'string' && rawType.trim() === '') issues.push('productType empty');
      else if (!normalizedType) issues.push('productType noncanonical');
      else if (rawType !== normalizedType) issues.push(`productType noncanonical spelling (would normalize to ${normalizedType})`);
      if (!category) issues.push('category missing or unresolved');
      else if (mappedType && normalizedType && mappedType !== normalizedType) {
        issues.push(`productType/category conflict (${normalizedType} vs ${mappedType})`);
      } else if (mappedType && !normalizedType) {
        issues.push(`productType can be inferred as ${mappedType} from category`);
      }
      if (category && category.isActive === false) issues.push('category inactive');
      if (issues.length) findings.push({
        id: String(product._id),
        legacyId: product.legacyId ?? null,
        name: product.name,
        sku: product.sku,
        rawProductType: rawType ?? null,
        normalizedProductType: normalizedType ?? null,
        category: category ? { id: String(category._id), name: category.name, slug: category.slug } : null,
        categoryProductType: mappedType ?? null,
        isActive: Boolean(product.isActive),
        issues,
      });
    }

    console.log(JSON.stringify({
      readOnly: true,
      productCount: products.length,
      categoryCount: categories.length,
      recordsWithFindings: findings.length,
      findings,
    }, null, 2));
  } catch (error) {
    console.error(`Catalog diagnostic failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
