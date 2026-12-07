// Run with: npm test (after npm run build). Uses only Node built-ins.
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const { default: worker } = await import(pathToFileURL(join(root, 'dist/server/index.js')));
globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
const get = (path, env = {}) =>
  worker.fetch(new Request('https://site.test' + path), env, { waitUntil() {} });
const realFetch = globalThis.fetch;
const realNow = Date.now;

try {
  // Page: one nonced script, icons referenced by URL, no inline icon data.
  let response = await get('/');
  assert.equal(response.status, 200);
  const nonce = /nonce-([^']+)'/.exec(response.headers.get('Content-Security-Policy'))[1];
  const html = await response.text();
  assert.equal(html.split(`<script nonce="${nonce}">`).length, 2, 'exactly one nonced script');
  assert.ok(html.includes('icons/doctor.webp'));
  assert.ok(!html.includes('data:image/webp;base64'));

  // Icons: served from the embedded map; unknown or traversal paths are 404.
  response = await get('/icons/doctor.webp');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'image/webp');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), readFileSync(join(root, 'src/icons/doctor.webp')));
  for (const path of ['/icons/missing.webp', '/icons/..%2Fx', '/icons/__proto__']) {
    assert.equal((await get(path)).status, 404, path);
  }

  // Images.
  response = await get('/couple.png');
  assert.equal(response.headers.get('Content-Type'), 'image/png');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), readFileSync(join(root, 'dist/couple.png')));

  // Role catalog: missing key, upstream failure remembered for a while, then retried.
  assert.equal((await get('/api/roles')).status, 503);
  let upstreamCalls = 0;
  globalThis.fetch = async () => { upstreamCalls++; throw new Error('upstream down'); };
  const keyed = { WOLVESVILLE_API_KEY: 'test-key' };
  response = await get('/api/roles', keyed);
  assert.equal(response.status, 502);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal((await get('/api/roles', keyed)).status, 502);
  assert.equal(upstreamCalls, 1, 'failure is cached');
  Date.now = () => realNow() + 61_000;
  await get('/api/roles', { WOLVESVILLE_API_KEY: 'test-key-2' });
  assert.equal(upstreamCalls, 2, 'retried after the TTL');

  // Success path.
  Date.now = () => realNow() + 200_000;
  globalThis.fetch = async () => new Response(
    JSON.stringify({ roles: [{ id: 'a', name: 'Doctor', team: 'VILLAGE', image: { url: 'https://cdn.wolvesville.com/x.png' } }] }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  response = await get('/api/roles', { WOLVESVILLE_API_KEY: 'test-key-3' });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).roles[0].name, 'Doctor');
  console.log('worker tests passed');
} finally {
  globalThis.fetch = realFetch;
  Date.now = realNow;
}
