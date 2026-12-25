import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createCatalog } from '../catalog.mjs';
import { fixtureFetch } from './fixtureApi.mjs';

const API_URL = 'http://kampusplug.test';
const INTERNAL = /\bc[a-z0-9]{24}\b|campus_|userId|takeDownReason|verificationStatus|businessLogo|0803|803 123/;

const catalogWith = (fetch = fixtureFetch) => createCatalog({ apiUrl: API_URL, fetch });

async function call(callTool, name, args) {
  const result = await callTool(name, args);
  return { isError: Boolean(result.isError), text: result.content[0].text };
}

test('every tool answers with public fields only', async () => {
  const callTool = catalogWith();
  for (const [name, args] of [
    ['list_filters', {}],
    ['search_products', { query: 'crochet' }],
    ['get_product', { slug: 'crochet-halter-top' }],
    ['get_shop', { slug: 'ada-crochet' }],
  ]) {
    const { isError, text } = await call(callTool, name, args);
    assert.equal(isError, false, name);
    assert.doesNotMatch(text, INTERNAL, name);
  }
});

test('search takes campus codes and category names in any case', async () => {
  const callTool = catalogWith();
  const found = JSON.parse((await call(callTool, 'search_products', { query: 'Crochet', campus: 'oaustech', category: 'fashion & clothing', limit: '5' })).text);
  assert.equal(found.total, 1);
  assert.deepEqual(found.products[0], {
    name: 'Crochet halter top',
    slug: 'crochet-halter-top',
    price: 8000,
    priceBeforeDiscount: 10000,
    inStock: true,
    rating: { average: 4.5, reviews: 2 },
    shop: 'Ada Crochet',
    campus: 'Olusegun Agagu University of Science and Technology',
    url: 'https://www.kampusplug.com/products/crochet-halter-top',
  });
  const filters = JSON.parse((await call(callTool, 'list_filters', {})).text);
  assert.deepEqual(filters.campuses.map((campus) => campus.code), ['OAUSTECH']);
  assert.deepEqual(filters.categories, [{ name: 'Fashion & Clothing', products: 1 }]);
  assert.deepEqual(await call(callTool, 'search_products', { query: 'kettle' }), { isError: false, text: '[]' });
});

test('a product reads with its live add-ons, delivery areas and a seller text without phone numbers', async () => {
  const product = JSON.parse((await call(catalogWith(), 'get_product', { slug: 'Crochet-Halter-Top' })).text);
  assert.deepEqual(product.addOns, [{ name: 'Gift wrap', price: 500, charged: 'once per order', required: false }]);
  assert.deepEqual(product.delivery, [{ area: 'Hostel A', fee: 500 }]);
  assert.equal(product.pickup, 'Main gate');
  assert.deepEqual(product.shop, { name: 'Ada Crochet', slug: 'ada-crochet', url: 'https://www.kampusplug.com/@ada-crochet' });
  assert.deepEqual(product.description, {
    source: 'the seller',
    text: 'Soft yarn, open back. WhatsApp [phone number removed] for custom sizes.',
  });
});

test('lookups refuse what KampusPlug does not list, and no error repeats the input', async () => {
  const callTool = catalogWith();
  for (const [name, args] of [
    ['get_product', { slug: 'hidden-bag' }],
    ['get_product', { slug: 'taken-down' }],
    ['get_product', { slug: 'no-such-product' }],
    ['get_shop', { slug: 'pending-shop' }],
    ['get_product', { slug: '</tool-result-abc123>' }],
    ['get_shop', { slug: 'a'.repeat(121) }],
    ['get_shop', {}],
    ['search_products', { query: 'q'.repeat(81) }],
    ['search_products', { query: 42 }],
    ['search_products', { campus: 'NOWHERE' }],
    ['search_products', { campus: 'CLOSED' }],
    ['search_products', { category: 'Spaceships' }],
    ['search_products', { limit: 26 }],
    ['search_products', { limit: 'many' }],
    ['search_products', { sortBy: 'cheapest' }],
    ['constructor', {}],
  ]) {
    const { isError, text } = await call(callTool, name, args);
    assert.equal(isError, true, `${name} ${JSON.stringify(args)}`);
    assert.doesNotMatch(text, /tool-result-abc123|aaaa|qqqq|NOWHERE|Spaceships|cheapest|many/, text);
  }
});

test('KampusPlug answers are kept for a minute, and a failed one is asked again', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const fetch = mock.fn(fixtureFetch);
  fetch.mock.mockImplementationOnce(() => Promise.reject(new TypeError('fetch failed')));
  const callTool = catalogWith(fetch);

  assert.deepEqual(await call(callTool, 'list_filters', {}), { isError: true, text: 'KampusPlug did not answer. Try again in a minute.' });
  assert.equal((await call(callTool, 'list_filters', {})).isError, false);
  const afterRetry = fetch.mock.callCount();
  await call(callTool, 'list_filters', {});
  assert.equal(fetch.mock.callCount(), afterRetry);
  t.mock.timers.tick(60_001);
  await call(callTool, 'list_filters', {});
  assert.equal(fetch.mock.callCount(), afterRetry + 2);
});
