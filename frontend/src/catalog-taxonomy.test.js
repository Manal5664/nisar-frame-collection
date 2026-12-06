import assert from 'node:assert/strict';
import test from 'node:test';
import {
  inferProductTypeFromCategory,
  normalizeProductType,
  resolveProductType,
} from './catalog-taxonomy.js';

test('product type normalization handles missing, null, empty, lowercase and supported aliases', () => {
  for (const value of [undefined, null, '', '   ']) assert.equal(normalizeProductType(value), undefined);
  assert.equal(normalizeProductType('frame'), 'FRAME');
  assert.equal(normalizeProductType('Wall Frames'), 'FRAME');
  assert.equal(normalizeProductType('wall-clock'), 'CLOCK');
  assert.equal(normalizeProductType('Home Decor'), 'DECOR');
  assert.equal(normalizeProductType('spectacles'), undefined);
  assert.equal(normalizeProductType(' frame '), 'FRAME');
  assert.equal(normalizeProductType('Wall Frames'), 'FRAME');
  assert.equal(normalizeProductType('frame-type'), undefined);
});

test('categories infer a product type and conflicts remain detectable', () => {
  const wallFrames = { name: 'Wall Frames', slug: 'wall-frames' };
  const mirrors = { name: 'Decorative Mirrors', slug: 'decorative-mirrors' };
  assert.equal(inferProductTypeFromCategory(wallFrames), 'FRAME');
  assert.equal(inferProductTypeFromCategory(mirrors), 'MIRROR');
  assert.equal(resolveProductType(null, wallFrames).productType, 'FRAME');
  assert.equal(resolveProductType('frames', wallFrames).conflict, false);
  assert.equal(resolveProductType('FRAME', mirrors).conflict, true);
  assert.deepEqual(resolveProductType(undefined, wallFrames), {
    productType: 'FRAME', mappedProductType: 'FRAME', conflict: false,
  });
  assert.deepEqual(resolveProductType('mirror', mirrors), {
    productType: 'MIRROR', mappedProductType: 'MIRROR', conflict: false,
  });
  for (const value of [undefined, null, '', '   ']) {
    assert.equal(resolveProductType(value, wallFrames).productType, 'FRAME');
  }
  for (const value of ['MIRROR', 'mirror', 'Wall Mirrors']) {
    assert.equal(resolveProductType(value, wallFrames).conflict, true);
  }
});
