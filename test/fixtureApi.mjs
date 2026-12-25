import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const FIXTURE_PORT = Number(process.env.FIXTURE_PORT ?? 7301);
const cuid = (name) => `c${name}`.padEnd(25, '0');
const CAMPUS_NAME = 'Olusegun Agagu University of Science and Technology';

const CAMPUSES = [
  { id: 'campus_oaustech', code: 'OAUSTECH', name: CAMPUS_NAME, city: 'Okitipupa', state: 'Ondo', isActive: true, locationCount: 3 },
  { id: 'campus_closed', code: 'CLOSED', name: 'Closed Campus', city: 'Nowhere', state: 'Lagos', isActive: false, locationCount: 0 },
];

const CATEGORIES = [
  { id: cuid('fashion'), name: 'Fashion & Clothing', formerSlugs: [], productCount: 1 },
  { id: cuid('furniture'), name: 'Furniture', formerSlugs: [], productCount: 0 },
];

const SHOP = {
  id: cuid('shop'),
  slug: 'ada-crochet',
  userId: cuid('user'),
  businessName: 'Ada Crochet',
  businessLogo: 'https://cdn.kampusplug.com/images/logo.webp',
  businessDescription: 'Handmade crochet tops. Call 08031234567 to order.',
  campus: CAMPUS_NAME,
  campusId: 'campus_oaustech',
  pickupLocation: 'Main gate',
  verificationStatus: 'APPROVED',
  verifiedAt: '2026-11-17T21:55:01.212Z',
  _count: { Product: 3, activeProducts: 1 },
};

const SHOPS = {
  [SHOP.slug]: SHOP,
  'pending-shop': { ...SHOP, id: cuid('pending'), slug: 'pending-shop', verificationStatus: 'PENDING' },
};

const product = (slug, fields = {}) => ({
  id: cuid(slug.replace(/-/g, '').slice(0, 12)),
  businessId: SHOP.id,
  categoryId: CATEGORIES[0].id,
  name: 'Crochet halter top',
  slug,
  description: 'Soft yarn, open back. WhatsApp +234 803 123 4567 for custom sizes.',
  price: 8000,
  compareAtPrice: 10000,
  stock: 5,
  isActive: true,
  takeDownReason: null,
  ratingAvg: 4.5,
  ratingCount: 2,
  popularity: 2063.8,
  ...fields,
});

const LISTED = product('crochet-halter-top');

const LISTING_CARD = {
  ...LISTED,
  Business: {
    id: SHOP.id,
    businessName: SHOP.businessName,
    verifiedAt: SHOP.verifiedAt,
    Campus: { id: 'campus_oaustech', code: 'OAUSTECH', name: CAMPUS_NAME },
  },
};

const PRODUCT_BUSINESS = {
  id: SHOP.id,
  slug: SHOP.slug,
  businessName: SHOP.businessName,
  campus: CAMPUS_NAME,
  pickupLocation: SHOP.pickupLocation,
  verificationStatus: 'APPROVED',
  verifiedAt: SHOP.verifiedAt,
};

const PRODUCTS = {
  [LISTED.slug]: {
    ...LISTED,
    Business: PRODUCT_BUSINESS,
    Addon: [
      { id: cuid('giftwrap'), name: 'Gift wrap', price: 500, pricingMode: 'PER_ORDER', isRequired: false, isActive: true },
      { id: cuid('oldaddon'), name: 'Old add-on', price: 100, pricingMode: 'PER_UNIT', isRequired: false, isActive: false },
    ],
  },
  'hidden-bag': { ...product('hidden-bag', { isActive: false }), Business: PRODUCT_BUSINESS, Addon: [] },
  'taken-down': { ...product('taken-down', { takeDownReason: 'Counterfeit' }), Business: PRODUCT_BUSINESS, Addon: [] },
};

const DELIVERY = {
  deliveryOptions: [
    { id: cuid('hostela'), name: 'Hostel A', price: 500, isActive: true, campusLocationId: cuid('location') },
    { id: cuid('closed'), name: 'Closed area', price: 900, isActive: false, campusLocationId: cuid('location') },
  ],
};

function listing(params) {
  const words = (params.get('search') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const limit = Number(params.get('limit') ?? 20);
  const found = [LISTING_CARD].filter(
    (card) =>
      words.every((word) => card.name.toLowerCase().includes(word)) &&
      (!params.get('campusId') || params.get('campusId') === card.Business.Campus.id) &&
      (!params.get('category') || params.get('category') === card.categoryId) &&
      (!params.get('businessId') || params.get('businessId') === card.businessId),
  );
  return { products: found.slice(0, limit), pagination: { total: found.length, limit, offset: 0, hasMore: found.length > limit } };
}

const NOT_FOUND = [404, { message: 'Not found', statusCode: 404 }];

function fixtureResponse(url) {
  const { pathname, searchParams } = new URL(url);
  const route = /^\/(?:products\/slug\/([^/]+)|businesses\/slug\/([^/]+)|businesses\/([^/]+)\/delivery-options)$/.exec(pathname);
  if (pathname === '/campuses') {
    return [200, CAMPUSES];
  }
  if (pathname === '/products/categories') {
    return [200, CATEGORIES];
  }
  if (pathname === '/products') {
    return [200, listing(searchParams)];
  }
  if (route?.[1]) {
    return Object.hasOwn(PRODUCTS, route[1]) ? [200, PRODUCTS[route[1]]] : NOT_FOUND;
  }
  if (route?.[2]) {
    return Object.hasOwn(SHOPS, route[2]) ? [200, SHOPS[route[2]]] : NOT_FOUND;
  }
  if (route?.[3]) {
    return [200, DELIVERY];
  }
  return NOT_FOUND;
}

export async function fixtureFetch(url) {
  const [status, body] = fixtureResponse(String(url));
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  createServer((request, response) => {
    const [status, body] = fixtureResponse(`http://localhost${request.url}`);
    response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  }).listen(FIXTURE_PORT, () => console.log(`Fixture KampusPlug API on http://localhost:${FIXTURE_PORT}`));
}
