const PREFLIGHT_MAX_AGE_SECONDS = '600';
const IPV4_IN_IPV6 = /^::ffff:(\d+(?:\.\d+){3})$/i;
const IPV6_GROUPS = 8;
const IPV6_NETWORK_GROUPS = 4;

function allowList(allowed) {
  return allowed.split(',').map((item) => item.trim()).filter(Boolean);
}

function hostOf(origin) {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

function isOwnOrigin(request, origin) {
  return request.headers['sec-fetch-site'] === 'same-origin' || hostOf(origin) === request.headers.host;
}

export function corsHeaders(origin, allowed, requestedHeaders) {
  const list = allowList(allowed);
  const anyOrigin = list.includes('*');
  if (!origin || !(anyOrigin || list.includes(origin))) {
    return {};
  }
  return {
    'access-control-allow-origin': anyOrigin ? '*' : origin,
    ...(anyOrigin ? {} : { vary: 'Origin' }),
    'access-control-allow-methods': 'POST',
    ...(requestedHeaders ? { 'access-control-allow-headers': requestedHeaders } : {}),
    'access-control-max-age': PREFLIGHT_MAX_AGE_SECONDS,
    'access-control-expose-headers': 'mcp-session-id',
  };
}

export function answerBeforeMcp(request, response, allowed) {
  const origin = typeof request.headers.origin === 'string' ? request.headers.origin : undefined;
  const headers = corsHeaders(origin, allowed, request.headers['access-control-request-headers']);
  if (origin && !isOwnOrigin(request, origin) && !headers['access-control-allow-origin']) {
    response.writeHead(403).end();
    return true;
  }
  if (request.method === 'OPTIONS') {
    response.writeHead(204, headers).end();
    return true;
  }
  if (request.method !== 'POST') {
    response.writeHead(405, { allow: 'POST, OPTIONS', ...headers }).end();
    return true;
  }
  for (const [name, value] of Object.entries(headers)) {
    response.setHeader(name, value);
  }
  return false;
}

export function networkOf(address) {
  const mapped = IPV4_IN_IPV6.exec(address);
  if (mapped || !address.includes(':')) {
    return mapped ? mapped[1] : address;
  }
  const [head, tail] = address.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const skipped = tail === undefined ? 0 : Math.max(IPV6_GROUPS - left.length - right.length, 0);
  return [...left, ...new Array(skipped).fill('0'), ...right]
    .slice(0, IPV6_NETWORK_GROUPS)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':');
}

export function createRateLimit({ limit = 60, windowMs = 60_000, maxNetworks = 10_000 } = {}) {
  const windows = new Map();
  const secondsLeft = (entry, now) => Math.ceil((entry.start + windowMs - now) / 1000);

  return function take(address, now = Date.now()) {
    for (const [network, entry] of windows) {
      if (now - entry.start < windowMs) {
        break;
      }
      windows.delete(network);
    }
    const network = networkOf(address);
    const entry = windows.get(network);
    if (entry) {
      entry.count += 1;
      return { ok: entry.count <= limit, retryAfterSeconds: secondsLeft(entry, now) };
    }
    if (windows.size >= maxNetworks) {
      return { ok: false, retryAfterSeconds: secondsLeft(windows.values().next().value, now) };
    }
    windows.set(network, { start: now, count: 1 });
    return { ok: true, retryAfterSeconds: 0 };
  };
}

export function visitorAddress(request, trustedHeader) {
  const forwarded = trustedHeader ? request.headers[trustedHeader] : undefined;
  const addedByProxy = typeof forwarded === 'string' ? forwarded.split(',').at(-1).trim() : '';
  return addedByProxy || request.socket.remoteAddress || 'unknown';
}

export function answerTooManyRequests(response, retryAfterSeconds) {
  response
    .writeHead(429, { 'content-type': 'application/json', 'retry-after': String(retryAfterSeconds) })
    .end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Too many requests, retry later.' } }));
}
