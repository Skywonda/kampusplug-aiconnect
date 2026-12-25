import { checkToolResult } from '@tensorpass/aiconnect';
import { chatPolicy } from './chatPolicy.mjs';

export const SITE_URL = 'https://www.kampusplug.com';
const CACHE_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 500;
const REQUEST_TIMEOUT_MS = 10_000;
const DEFAULT_LIMIT = 12;
const MAX_LIMIT = 25;
const QUERY_MAX_LENGTH = 80;
const CAMPUS_MAX_LENGTH = 20;
const CATEGORY_MAX_LENGTH = 60;
const SLUG_MAX_LENGTH = 120;
const SELLER_TEXT_MAX_LENGTH = 1200;
const SLUG = /^[a-z0-9-]+$/;
const PHONE_NUMBER = /(?:\+?234[\s-]?|\b0)[789][01]\d(?:[\s-]?\d){7}\b/g;
const SORT_OPTIONS = ['newest', 'popular', 'bestSellers', 'topRated'];
const READ_ONLY = { readOnlyHint: true, openWorldHint: false };

const slugInput = (description) => ({
  type: 'string',
  maxLength: SLUG_MAX_LENGTH,
  pattern: SLUG.source,
  description,
});

export const TOOLS = [
  {
    name: 'list_filters',
    title: 'List campuses and categories',
    description:
      'List the campuses KampusPlug serves, with the code search_products takes, and the product categories with how many products each holds. Call it once before the first search.',
    inputSchema: { type: 'object', properties: {} },
    annotations: READ_ONLY,
  },
  {
    name: 'search_products',
    title: 'Search products',
    description:
      'Search the products verified student sellers have listed. Each filter narrows the results, so send only the filters the visitor named. With no filter it lists the newest products. If nothing matches, drop a filter or try other words.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          maxLength: QUERY_MAX_LENGTH,
          description: 'Words to find in product names, descriptions and tags, such as "rechargeable fan". Leave it out to browse.',
        },
        campus: {
          type: 'string',
          maxLength: CAMPUS_MAX_LENGTH,
          description: "The code of the visitor's campus from list_filters, such as OAUSTECH. Leave it out for every campus.",
        },
        category: {
          type: 'string',
          maxLength: CATEGORY_MAX_LENGTH,
          description: 'A category name from list_filters, such as "Phones & Tablets". Leave it out for every category.',
        },
        sortBy: {
          type: 'string',
          enum: SORT_OPTIONS,
          description:
            'newest: listed most recently. popular: most viewed and liked. bestSellers: most bought. topRated: best reviewed. A search puts the best matches first and uses this order between equal matches. Leave it out for newest.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: MAX_LIMIT,
          description: `How many products to return, ${DEFAULT_LIMIT} when left out.`,
        },
      },
    },
    annotations: READ_ONLY,
  },
  {
    name: 'get_product',
    title: 'Read a product',
    description:
      "Read one product: its description, add-ons, stock, the shop's pickup point and the delivery areas with their fees.",
    inputSchema: {
      type: 'object',
      properties: { slug: slugInput('The slug of a product from search_products, such as "crochet-halter-top".') },
      required: ['slug'],
    },
    annotations: READ_ONLY,
  },
  {
    name: 'get_shop',
    title: 'Read a shop',
    description: "Read one shop: what it sells, its campus, pickup point, delivery areas with their fees, and its newest products.",
    inputSchema: {
      type: 'object',
      properties: { slug: slugInput('The shop slug from get_product, such as "crochet-by-adura".') },
      required: ['slug'],
    },
    annotations: READ_ONLY,
  },
];

class ToolError extends Error {}

class UpstreamError extends Error {}

function readText(value, name, maxLength) {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new ToolError(`${name} must be text.`);
  }
  if (value.length > maxLength) {
    throw new ToolError(`${name} must be at most ${maxLength} characters.`);
  }
  return value.trim() || undefined;
}

function readLimit(value) {
  if (value === undefined || value === null) {
    return DEFAULT_LIMIT;
  }
  const limit = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new ToolError(`limit must be a whole number from 1 to ${MAX_LIMIT}.`);
  }
  return limit;
}

function readSort(value) {
  if (!SORT_OPTIONS.includes(value)) {
    throw new ToolError(`sortBy must be one of ${SORT_OPTIONS.join(', ')}.`);
  }
  return value;
}

function readSlug(value, source) {
  const slug = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (slug.length > SLUG_MAX_LENGTH || !SLUG.test(slug)) {
    throw new ToolError(`slug must be the lowercase slug ${source} gives, such as "crochet-halter-top".`);
  }
  return slug;
}

function sellerText(text) {
  if (!text) {
    return null;
  }
  return { source: 'the seller', text: text.replace(PHONE_NUMBER, '[phone number removed]').slice(0, SELLER_TEXT_MAX_LENGTH) };
}

function isListedProduct(product) {
  return Boolean(product?.isActive) && !product.takeDownReason && product.Business?.verificationStatus === 'APPROVED';
}

function productCard(product) {
  return {
    name: product.name,
    slug: product.slug,
    price: product.price,
    ...(product.compareAtPrice > product.price ? { priceBeforeDiscount: product.compareAtPrice } : {}),
    inStock: product.stock > 0,
    rating: product.ratingCount > 0 ? { average: product.ratingAvg, reviews: product.ratingCount } : null,
    shop: product.Business.businessName,
    campus: product.Business.Campus?.name ?? product.Business.campus,
    url: `${SITE_URL}/products/${product.slug}`,
  };
}

function addOn(addon) {
  return {
    name: addon.name,
    price: addon.price,
    charged: addon.pricingMode === 'PER_UNIT' ? 'per item' : 'once per order',
    required: addon.isRequired,
  };
}

function deliveryArea(option) {
  return { area: option.name, fee: option.price };
}

function createApi(apiUrl, fetch) {
  const cache = new Map();
  return function get(path) {
    const now = Date.now();
    const hit = cache.get(path);
    if (hit && hit.expires > now) {
      return hit.value;
    }
    cache.delete(path);
    if (cache.size >= CACHE_MAX_ENTRIES) {
      cache.delete(cache.keys().next().value);
    }
    const value = fetch(new URL(path, apiUrl), {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).then((response) => {
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new UpstreamError(`KampusPlug answered ${response.status} for ${path}`);
      }
      return response.json();
    });
    cache.set(path, { value, expires: now + CACHE_TTL_MS });
    value.catch(() => cache.delete(path));
    return value;
  };
}

function textResult(text, isError = false) {
  return { content: [{ type: 'text', text }], ...(isError ? { isError } : {}) };
}

export function createCatalog({ apiUrl, fetch = globalThis.fetch }) {
  const get = createApi(apiUrl, fetch);

  async function activeCampuses() {
    return (await get('/campuses')).filter((campus) => campus.isActive);
  }

  async function campusId(code) {
    const campus = (await activeCampuses()).find((item) => item.code.toLowerCase() === code.toLowerCase());
    if (!campus) {
      throw new ToolError('That campus code is not on KampusPlug. list_filters gives the code of each campus.');
    }
    return campus.id;
  }

  async function categoryId(name) {
    const category = (await get('/products/categories')).find((item) => item.name.toLowerCase() === name.toLowerCase());
    if (!category) {
      throw new ToolError('That category is not on KampusPlug. list_filters gives the name of each category.');
    }
    return category.id;
  }

  async function deliveryAreas(businessId) {
    const answer = await get(`/businesses/${encodeURIComponent(businessId)}/delivery-options`);
    return (answer?.deliveryOptions ?? []).filter((option) => option.isActive).map(deliveryArea);
  }

  const handlers = {
    async list_filters() {
      const [campuses, categories] = await Promise.all([activeCampuses(), get('/products/categories')]);
      return {
        campuses: campuses.map(({ code, name, city, state }) => ({ code, name, city, state })),
        categories: categories
          .filter((category) => category.productCount > 0)
          .map(({ name, productCount }) => ({ name, products: productCount })),
      };
    },

    async search_products(args) {
      const params = new URLSearchParams({ limit: String(readLimit(args.limit)) });
      const query = readText(args.query, 'query', QUERY_MAX_LENGTH);
      const campus = readText(args.campus, 'campus', CAMPUS_MAX_LENGTH);
      const category = readText(args.category, 'category', CATEGORY_MAX_LENGTH);
      if (query) {
        params.set('search', query);
      }
      if (campus) {
        params.set('campusId', await campusId(campus));
      }
      if (category) {
        params.set('category', await categoryId(category));
      }
      if (args.sortBy !== undefined && args.sortBy !== null) {
        params.set('sortBy', readSort(args.sortBy));
      }
      const { products, pagination } = await get(`/products?${params}`);
      if (products.length === 0) {
        return [];
      }
      return { currency: 'NGN', total: pagination.total, products: products.map(productCard) };
    },

    async get_product(args) {
      const product = await get(`/products/slug/${readSlug(args.slug, 'search_products')}`);
      if (!isListedProduct(product)) {
        throw new ToolError('No product on KampusPlug has that slug. search_products gives the slug of each product.');
      }
      return {
        currency: 'NGN',
        ...productCard(product),
        stock: product.stock,
        description: sellerText(product.description),
        addOns: (product.Addon ?? []).filter((addon) => addon.isActive !== false).map(addOn),
        shop: {
          name: product.Business.businessName,
          slug: product.Business.slug,
          url: `${SITE_URL}/@${product.Business.slug}`,
        },
        pickup: product.Business.pickupLocation ?? null,
        delivery: await deliveryAreas(product.businessId),
      };
    },

    async get_shop(args) {
      const shop = await get(`/businesses/slug/${readSlug(args.slug, 'get_product')}`);
      if (shop?.verificationStatus !== 'APPROVED') {
        throw new ToolError('No shop on KampusPlug has that slug. get_product gives the shop slug of each product.');
      }
      const listing = new URLSearchParams({ businessId: shop.id, limit: String(DEFAULT_LIMIT) });
      const [{ products }, delivery] = await Promise.all([get(`/products?${listing}`), deliveryAreas(shop.id)]);
      return {
        currency: 'NGN',
        name: shop.businessName,
        slug: shop.slug,
        about: sellerText(shop.businessDescription),
        campus: shop.campus,
        pickup: shop.pickupLocation ?? null,
        delivery,
        listedProducts: shop._count?.activeProducts ?? products.length,
        newestProducts: products.map(productCard),
        url: `${SITE_URL}/@${shop.slug}`,
      };
    },
  };

  return async function callTool(name, args) {
    if (!Object.hasOwn(handlers, name)) {
      return textResult('There is no such tool.', true);
    }
    try {
      const text = JSON.stringify(await handlers[name](args ?? {}));
      return checkToolResult(text, chatPolicy).ok ? textResult(text) : textResult('This result is not available.', true);
    } catch (error) {
      if (error instanceof ToolError) {
        return textResult(error.message, true);
      }
      console.error(error);
      return textResult('KampusPlug did not answer. Try again in a minute.', true);
    }
  };
}
