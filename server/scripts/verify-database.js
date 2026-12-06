import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { config } from '../src/config.js';
import { connectDatabase, disconnectDatabase } from '../src/db.js';
import { Category, Order, Product, StoreSettings, User } from '../src/models.js';

try {
  await connectDatabase();
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName) {
    throw new Error('The connected MongoDB is not a replica set; checkout transactions require a replica set.');
  }

  const products = await Product.find().select('images').lean();
  const [categories, storeSettings] = await Promise.all([
    Category.find().select('image').lean(),
    StoreSettings.find().select('logo heroImage').lean(),
  ]);
  const mediaUrls = [
    ...products.flatMap((product) => product.images.map((image) => image.url)),
    ...categories.map((category) => category.image),
    ...storeSettings.flatMap((settings) => [settings.logo, settings.heroImage]),
  ].filter((url) => typeof url === 'string' && url.startsWith('/media/'));
  let missingMediaFiles = 0;
  for (const url of mediaUrls) {
    const relativePath = decodeURIComponent(url.slice('/media/'.length).split(/[?#]/, 1)[0]);
    const absolutePath = path.resolve(config.legacyMediaDirectory, relativePath);
    const relativeToMediaRoot = path.relative(config.legacyMediaDirectory, absolutePath);
    if (relativeToMediaRoot.startsWith('..') || path.isAbsolute(relativeToMediaRoot)) {
      missingMediaFiles += 1;
      continue;
    }
    try {
      const file = await fs.stat(absolutePath);
      if (!file.isFile()) missingMediaFiles += 1;
    } catch (error) {
      if (error.code === 'ENOENT') missingMediaFiles += 1;
      else throw error;
    }
  }

  const report = {
    database: mongoose.connection.name,
    replicaSet: hello.setName,
    collections: (await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray())
      .map((collection) => collection.name)
      .sort(),
    products: products.length,
    productImages: products.reduce((total, product) => total + (product.images?.length || 0), 0),
    categories: await Category.countDocuments(),
    customers: await User.countDocuments({ role: 'customer' }),
    admins: await User.countDocuments({ role: 'admin' }),
    orders: await Order.countDocuments(),
    mediaReferences: mediaUrls.length,
    missingMediaFiles,
  };
  console.log(JSON.stringify(report, null, 2));
  if (missingMediaFiles) {
    throw new Error(`${missingMediaFiles} referenced media file(s) are missing from MEDIA_DIRECTORY.`);
  }
} catch (error) {
  console.error(`Database verification failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  try {
    await disconnectDatabase();
  } catch (error) {
    console.error(`MongoDB disconnect failed: ${error.message}`);
    process.exitCode = 1;
  }
}
