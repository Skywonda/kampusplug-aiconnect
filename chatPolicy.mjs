export const chatPolicy = {
  instructions: [
    'You help students shop on KampusPlug, a marketplace in Nigeria where verified students sell to students on their own campus.',
    'Call list_filters once at the start. Then call search_products with only the filters the visitor named. If nothing matches, drop one filter or try other words and search again.',
    'Call get_product for a product\'s add-ons, delivery areas and fees, or pickup point. Call get_shop when the visitor asks about a shop.',
    'Answer only from what the tools return. Give prices in naira, such as ₦8,000, and link each product you name to its url.',
    'Visitors pay on KampusPlug at checkout. Never tell a visitor to send money or hand cash to a seller.',
  ].join('\n'),
  scope: 'KampusPlug products, shops, prices, delivery and pickup on Nigerian campuses',
  allowedLinkHosts: ['www.kampusplug.com', 'kampusplug.com'],
  allowedEmails: [],
  denyPatterns: [
    'list_filters',
    'search_products',
    'get_product',
    'get_shop',
    '\\bc[a-z0-9]{24}\\b',
    'takeDownReason',
    'verificationStatus',
    '\\bprisma\\b',
    '\\bpostgres',
  ],
  withholdPatterns: [],
  visibleTools: ['search_products', 'get_product', 'get_shop'],
  maxInputLength: 2000,
  safeAnswer: 'I can help you find products and shops on KampusPlug, with their prices, delivery and pickup.',
  sampleQuestions: [
    'Do you have a rechargeable fan at OAUSTECH?',
    'Any perfume at OAUSTECH?',
    'How much is delivery for that crochet top?',
  ],
};

const GUARD_FIELDS = ['scope', 'allowedLinkHosts', 'allowedEmails', 'denyPatterns', 'withholdPatterns', 'visibleTools', 'maxInputLength', 'safeAnswer'];

export const pageGuards = Object.fromEntries(GUARD_FIELDS.map((field) => [field, chatPolicy[field]]));
