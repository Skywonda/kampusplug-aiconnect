import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerBeforeMcp, createRateLimit, visitorAddress } from '../access.mjs';

function fakeResponse() {
  return {
    status: null,
    headers: {},
    writeHead(status, headers = {}) {
      this.status = status;
      Object.assign(this.headers, headers);
      return this;
    },
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end() {
      return this;
    },
  };
}

function answer({ method = 'POST', origin, allowed = '', host = 'localhost:7300', site, requestedHeaders }) {
  const request = {
    method,
    headers: { host, origin, 'sec-fetch-site': site, 'access-control-request-headers': requestedHeaders },
  };
  const response = fakeResponse();
  return { finished: answerBeforeMcp(request, response, allowed), response };
}

test('a visitor network gets its limit per window, an IPv6 visitor counted with its /64', () => {
  const take = createRateLimit({ limit: 2, windowMs: 1000 });
  assert.equal(take('2001:db8::1', 0).ok, true);
  assert.equal(take('2001:db8:0:0:ffff::2', 1).ok, true);
  assert.deepEqual(take('2001:0db8:0000:0000::3', 2), { ok: false, retryAfterSeconds: 1 });
  assert.equal(take('2001:db8:0:1::1', 3).ok, true);
  assert.equal(take('::ffff:10.0.0.1', 4).ok, true);
  assert.equal(take('10.0.0.1', 5).ok, true);
  assert.equal(take('10.0.0.1', 6).ok, false);
  assert.equal(take('2001:db8::1', 1000).ok, true);
});

test('a visitor is known by the last entry of the trusted header, the one the proxy adds', () => {
  const socket = { remoteAddress: '10.0.0.9' };
  assert.equal(visitorAddress({ headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.7' }, socket }, 'x-forwarded-for'), '203.0.113.7');
  assert.equal(visitorAddress({ headers: { 'cf-connecting-ip': '203.0.113.7' }, socket }, 'cf-connecting-ip'), '203.0.113.7');
  assert.equal(visitorAddress({ headers: { 'x-forwarded-for': '6.6.6.6' }, socket }, undefined), '10.0.0.9');
  assert.equal(visitorAddress({ headers: {}, socket }, 'x-forwarded-for'), '10.0.0.9');
});

test('the MCP route takes POST from its own page and the allowed sites only', () => {
  assert.equal(answer({ origin: 'https://evil.example' }).response.status, 403);
  assert.equal(answer({ origin: 'http://localhost:7300' }).finished, false);
  assert.equal(answer({ origin: 'https://proxied.example', site: 'same-origin' }).finished, false);
  assert.equal(answer({}).finished, false);
  assert.equal(answer({ method: 'GET' }).response.status, 405);

  const preflight = answer({
    method: 'OPTIONS',
    origin: 'https://www.kampusplug.com',
    allowed: 'https://www.kampusplug.com, https://kampusplug.com',
    requestedHeaders: 'content-type, mcp-protocol-version, mcp-method',
  }).response;
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers['access-control-allow-origin'], 'https://www.kampusplug.com');
  assert.equal(preflight.headers['access-control-allow-headers'], 'content-type, mcp-protocol-version, mcp-method');
  assert.equal(preflight.headers.vary, 'Origin');

  const anySite = answer({ origin: 'https://shop.example', allowed: '*' });
  assert.equal(anySite.finished, false);
  assert.equal(anySite.response.headers['access-control-allow-origin'], '*');
});
