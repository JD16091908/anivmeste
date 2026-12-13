const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');

process.env.NODE_ENV = 'production';
process.env.TRUST_PROXY_HOPS = '1';
process.env.KODIK_TOKEN = 'local-test-only';
const app = require('../src/app');

test('Production redirects HTTP and issues private Secure cookies behind the TLS proxy', async t => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  function request(protocol) {
    return new Promise((resolve, reject) => {
      http.get({
        host: '127.0.0.1', port: server.address().port, path: '/room/test',
        headers: { Host: 'anivmeste.ru', 'X-Forwarded-Proto': protocol }
      }, response => {
        response.resume();
        resolve(response);
      }).on('error', reject);
    });
  }
  const redirect = await request('http');
  assert.equal(redirect.statusCode, 308);
  assert.equal(redirect.headers.location, 'https://anivmeste.ru/room/test');
  const page = await request('https');
  assert.equal(page.statusCode, 200);
  assert.match(page.headers['strict-transport-security'], /max-age=/);
  assert.match(page.headers['set-cookie'][0], /^__Host-ani_session=.*; Secure;/);
  assert.match(page.headers['content-security-policy'], /upgrade-insecure-requests/);
  assert.match(page.headers['cache-control'], /no-store/);
});
