import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { answerBeforeMcp, answerTooManyRequests, createRateLimit, visitorAddress } from './access.mjs';
import { createCatalog, TOOLS } from './catalog.mjs';
import { chatPolicy, pageGuards } from './chatPolicy.mjs';

const PORT = Number(process.env.PORT ?? 7300);
const PUBLIC_URL = process.env.PUBLIC_URL ?? `http://localhost:${PORT}`;
const KAMPUSPLUG_API_URL = process.env.KAMPUSPLUG_API_URL ?? 'https://api.kampusplug.com';
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN ?? '';
const TRUSTED_IP_HEADER = process.env.TRUSTED_IP_HEADER?.toLowerCase();
const MAX_BODY_BYTES = 16 * 1024;
const MCP_PATH = '/api/mcp';
const SERVER_CARD_PATH = '/mcp/server-card';
const AI_CATALOG_PATH = '/.well-known/ai-catalog.json';
const SERVER_CARD_TYPE = 'application/mcp-server-card+json';

const SUGGESTIONS = ['Rechargeable fans at OAUSTECH', 'Perfume at OAUSTECH', "What's new in Fashion & Clothing?"];
const TOOL_LABELS = {
  list_filters: 'Reading campuses and categories',
  search_products: 'Searching KampusPlug',
  get_product: 'Reading the product',
  get_shop: 'Reading the shop',
};

const SERVER_CARD = {
  $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
  name: 'kampusplug-catalog',
  title: 'KampusPlug',
  version: '0.1.0',
  description: 'Search the products and shops of KampusPlug, the student marketplace on Nigerian campuses.',
  remotes: [{ type: 'streamable-http', url: new URL(MCP_PATH, PUBLIC_URL).href }],
};

const AI_CATALOG = {
  specVersion: '1.0',
  entries: [{ identifier: 'urn:air:kampusplug:mcp:catalog', type: SERVER_CARD_TYPE, url: SERVER_CARD_PATH }],
};

const DOCUMENTS = {
  [SERVER_CARD_PATH]: { type: SERVER_CARD_TYPE, body: SERVER_CARD },
  [AI_CATALOG_PATH]: { type: 'application/ai-catalog+json', body: AI_CATALOG },
};

const escapeAttribute = (value) =>
  value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

const PAGE = Object.entries({
  system: chatPolicy.instructions,
  guards: JSON.stringify(pageGuards),
  suggestions: JSON.stringify(SUGGESTIONS),
  toolLabels: JSON.stringify(TOOL_LABELS),
}).reduce(
  (page, [name, value]) => page.replace(`{{${name}}}`, escapeAttribute(value)),
  readFileSync(new URL('./index.html', import.meta.url), 'utf8'),
);

const callTool = createCatalog({ apiUrl: KAMPUSPLUG_API_URL });
const takeRequest = createRateLimit();

function catalogServer() {
  const server = new Server({ name: 'kampusplug-catalog', version: '0.1.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => callTool(params.name, params.arguments));
  return server;
}

async function handleMcp(request, response) {
  if (answerBeforeMcp(request, response, ALLOWED_ORIGIN)) {
    return;
  }
  const verdict = takeRequest(visitorAddress(request, TRUSTED_IP_HEADER));
  if (!verdict.ok) {
    answerTooManyRequests(response, verdict.retryAfterSeconds);
    return;
  }
  const server = catalogServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, maxRequestBodySize: MAX_BODY_BYTES });
  response.on('close', () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(request, response);
}

function handleDocument(request, response, document) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { allow: 'GET, HEAD' }).end();
    return;
  }
  response.writeHead(200, { 'content-type': `${document.type}; charset=utf-8` });
  response.end(request.method === 'HEAD' ? undefined : `${JSON.stringify(document.body, null, 2)}\n`);
}

function handlePage(request, response, pathname) {
  if (pathname !== '/' && pathname !== '/index.html') {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(request.method === 'HEAD' ? undefined : PAGE);
}

createServer((request, response) => {
  const { pathname } = new URL(request.url ?? '/', 'http://localhost');
  if (pathname === MCP_PATH) {
    handleMcp(request, response).catch((error) => {
      console.error(error);
      if (!response.headersSent) {
        response.writeHead(500).end();
      }
    });
    return;
  }
  if (Object.hasOwn(DOCUMENTS, pathname)) {
    handleDocument(request, response, DOCUMENTS[pathname]);
    return;
  }
  handlePage(request, response, pathname);
}).listen(PORT, () => console.log(`KampusPlug assistant on ${PUBLIC_URL}, reading ${KAMPUSPLUG_API_URL}`));
