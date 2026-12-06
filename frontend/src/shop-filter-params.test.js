import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearShopFilterParams,
  normalizeCategoryFilterParams,
  updateShopFilterParams,
} from './shop-filter-params.js';

test('selecting a category clears an earlier type and page filter', () => {
  const params = updateShopFilterParams(
    new URLSearchParams('type=FRAME&page=2&sort=newest'),
    'category',
    'gallery-frame-sets',
  );

  assert.equal(params.get('category'), 'gallery-frame-sets');
  assert.equal(params.has('type'), false);
  assert.equal(params.has('page'), false);
  assert.equal(params.get('sort'), 'newest');
});

test('category URLs drop stale type and page filters when loaded directly', () => {
  const params = normalizeCategoryFilterParams(
    new URLSearchParams('type=FRAME&category=gallery-frame-sets&page=3'),
    true,
  );

  assert.equal(params.get('category'), 'gallery-frame-sets');
  assert.equal(params.has('type'), false);
  assert.equal(params.has('page'), false);
});

test('an explicit type choice made after category selection remains active', () => {
  const params = updateShopFilterParams(
    new URLSearchParams('category=gallery-frame-sets'),
    'type',
    'FRAME',
  );

  assert.equal(params.get('category'), 'gallery-frame-sets');
  assert.equal(params.get('type'), 'FRAME');
});

test('pagination updates keep the selected page and active filters', () => {
  const params = updateShopFilterParams(
    new URLSearchParams('category=wall-clocks&sort=priceLow'),
    'page',
    '2',
  );

  assert.equal(params.get('page'), '2');
  assert.equal(params.get('category'), 'wall-clocks');
  assert.equal(params.get('sort'), 'priceLow');
});

test('removing one active filter preserves the rest and resets pagination', () => {
  const params = updateShopFilterParams(
    new URLSearchParams('q=calligraphy&category=wall-frames&shape=round&page=3&sort=priceLow'),
    'shape',
    '',
  );
  assert.equal(params.has('shape'), false);
  assert.equal(params.has('page'), false);
  assert.equal(params.get('q'), 'calligraphy');
  assert.equal(params.get('category'), 'wall-frames');
  assert.equal(params.get('sort'), 'priceLow');
});

test('clear all retains only the route type and removes query filters', () => {
  const cleared = clearShopFilterParams('FRAME');
  assert.equal(cleared.toString(), 'type=FRAME');
  assert.equal(clearShopFilterParams(undefined).toString(), '');
});

