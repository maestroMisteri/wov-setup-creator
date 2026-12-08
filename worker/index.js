const HTML = __SITE_HTML__;
// Split once per isolate; htmlResponse() only joins the parts with a fresh nonce.
const HTML_PARTS = HTML.split('<script>');
const COUPLE_PNG = __COUPLE_PNG__;
const EVIL_ALLIANCE_PNG = __EVIL_ALLIANCE_PNG__;
// Role icons, keyed by their path under the site root (e.g. "icons/doctor.webp").
const ICONS = __ICONS__;

const jsonHeaders = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=300',
  'X-Content-Type-Options': 'nosniff',
};
let roleCatalogCache = null;
let roleCatalogCachedAt = 0;
// After an upstream failure, don't call Wolvesville again for a while (per isolate).
const ROLE_CATALOG_FAILURE_TTL_MS = 60 * 1000;
let roleCatalogFailedAt = 0;
const decodedAssets = new Map();
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_CATALOG_BYTES = 2 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/webp', 'image/png', 'image/jpeg', 'image/gif', 'image/avif']);

async function readLimitedJson(response, limit) {
  const declaredLength = Number(response.headers.get('Content-Length'));
  if (declaredLength > limit) throw new Error('Catalog exceeds size limit');
  if (!response.body) throw new Error('Catalog response is empty');
  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > limit) {
        await reader.cancel();
        throw new Error('Catalog exceeds size limit');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

function decodeBase64(base64) {
  let bytes = decodedAssets.get(base64);
  if (!bytes) {
    bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
    decodedAssets.set(base64, bytes);
  }
  return bytes;
}

function assetResponse(base64, contentType) {
  return new Response(decodeBase64(base64), {
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function iconResponse(path) {
  const key = path.slice(1);
  if (!Object.hasOwn(ICONS, key)) return new Response('Not found', { status: 404 });
  return assetResponse(ICONS[key], 'image/webp');
}

function allowedImageUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      !url.hash &&
      (url.hostname === 'cdn.wolvesville.com' || url.hostname.endsWith('.cdn.wolvesville.com'))
      ? url : null;
  } catch {
    return null;
  }
}

async function rolesResponse(request, env, ctx) {
  if (!env.WOLVESVILLE_API_KEY) {
    return Response.json({ error: 'Role catalog is temporarily unavailable.' }, { status: 503 });
  }
  const cacheKey = new Request(new URL('/api/roles', request.url), { method: 'GET' });
  const edgeCached = await caches.default.match(cacheKey);
  if (edgeCached) return edgeCached;
  if (roleCatalogCache && Date.now() - roleCatalogCachedAt < 5 * 60 * 1000) {
    const response = new Response(roleCatalogCache, { headers: jsonHeaders });
    ctx.waitUntil(caches.default.put(cacheKey, response.clone()));
    return response;
  }
  if (roleCatalogFailedAt && Date.now() - roleCatalogFailedAt < ROLE_CATALOG_FAILURE_TTL_MS) {
    return catalogUnavailable();
  }
  try {
    const upstream = await fetch('https://api.wolvesville.com/roles?locale=en', {
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `Bot ${env.WOLVESVILLE_API_KEY}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
    });
    if (!upstream.ok) throw new Error(`Wolvesville roles returned ${upstream.status}`);
    const contentType = (upstream.headers.get('Content-Type') || '').split(';', 1)[0].trim().toLowerCase();
    if (contentType !== 'application/json') throw new Error('Invalid Wolvesville roles content type');
    const catalog = await readLimitedJson(upstream, MAX_CATALOG_BYTES);
    if (!Array.isArray(catalog.roles)) throw new Error('Invalid Wolvesville roles response');
    const roles = catalog.roles.flatMap(role => {
      if (typeof role.id !== 'string' || typeof role.name !== 'string' || typeof role.team !== 'string') return [];
      const image = allowedImageUrl(role.image?.url);
      if (!image) return [];
      return [{
        id: role.id,
        name: role.name,
        team: role.team,
        eventId: role.eventId || null,
        src: `/api/role-image?url=${encodeURIComponent(image.href)}`,
      }];
    });
    roleCatalogCache = JSON.stringify({
      roles,
      advancedRolesMapping: catalog.advancedRolesMapping || {},
    });
    roleCatalogCachedAt = Date.now();
    roleCatalogFailedAt = 0;
    const response = new Response(roleCatalogCache, { headers: jsonHeaders });
    ctx.waitUntil(caches.default.put(cacheKey, response.clone()));
    return response;
  } catch {
    roleCatalogFailedAt = Date.now();
    return catalogUnavailable();
  }
}

let roleIconCache = null;
let roleIconCachedAt = 0;
let roleIconFailedAt = 0;

async function roleIconsResponse(request, env, ctx) {
  if (!env.WOLVESVILLE_API_KEY) {
    return Response.json({ error: 'Role catalog is temporarily unavailable.' }, { status: 503 });
  }
  const cacheKey = new Request(new URL('/api/role-icons', request.url), { method: 'GET' });
  const edgeCached = await caches.default.match(cacheKey);
  if (edgeCached) return edgeCached;
  if (roleIconCache && Date.now() - roleIconCachedAt < 5 * 60 * 1000) {
    return new Response(roleIconCache, { headers: jsonHeaders });
  }
  if (roleIconFailedAt && Date.now() - roleIconFailedAt < ROLE_CATALOG_FAILURE_TTL_MS) {
    return catalogUnavailable();
  }
  try {
    const upstream = await fetch('https://api.wolvesville.com/items/roleIcons', {
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `Bot ${env.WOLVESVILLE_API_KEY}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
    });
    if (!upstream.ok) throw new Error(`Wolvesville role icons returned ${upstream.status}`);
    const contentType = (upstream.headers.get('Content-Type') || '').split(';', 1)[0].trim().toLowerCase();
    if (contentType !== 'application/json') throw new Error('Invalid Wolvesville role icons content type');
    const list = await readLimitedJson(upstream, MAX_CATALOG_BYTES);
    if (!Array.isArray(list)) throw new Error('Invalid Wolvesville role icons response');
    const icons = list.flatMap(item => {
      if (typeof item?.roleId !== 'string') return [];
      const image = allowedImageUrl(item.image?.url);
      if (!image) return [];
      return [{ roleId: item.roleId, src: `/api/role-image?url=${encodeURIComponent(image.href)}` }];
    });
    roleIconCache = JSON.stringify({ icons });
    roleIconCachedAt = Date.now();
    roleIconFailedAt = 0;
    const response = new Response(roleIconCache, { headers: jsonHeaders });
    ctx.waitUntil(caches.default.put(cacheKey, response.clone()));
    return response;
  } catch {
    roleIconFailedAt = Date.now();
    return catalogUnavailable();
  }
}

function catalogUnavailable() {
  return Response.json(
    { error: 'Role catalog is temporarily unavailable.' },
    { status: 502, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
  );
}

async function imageResponse(request) {
  const source = allowedImageUrl(new URL(request.url).searchParams.get('url'));
  if (!source) return new Response('Invalid image URL', { status: 400 });
  try {
    let current = source;
    let upstream;
    for (let redirects = 0; redirects <= 3; redirects += 1) {
      upstream = await fetch(current.href, {
        redirect: 'manual',
        signal: AbortSignal.timeout(10000),
      });
      if (![301, 302, 303, 307, 308].includes(upstream.status)) break;
      const location = upstream.headers.get('Location');
      if (!location || redirects === 3) return new Response('Image unavailable', { status: 502 });
      const next = allowedImageUrl(new URL(location, current).href);
      if (!next) return new Response('Image unavailable', { status: 502 });
      await upstream.body?.cancel();
      current = next;
    }
    const contentType = (upstream.headers.get('Content-Type') || '').split(';', 1)[0].trim().toLowerCase();
    const contentLength = Number(upstream.headers.get('Content-Length'));
    if (!upstream.ok || !ALLOWED_IMAGE_TYPES.has(contentType) || contentLength > MAX_IMAGE_BYTES) {
      await upstream.body?.cancel();
      return new Response('Image unavailable', { status: 502 });
    }
    let totalBytes = 0;
    const body = upstream.body?.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        totalBytes += chunk.byteLength;
        if (totalBytes > MAX_IMAGE_BYTES) throw new Error('Image exceeds size limit');
        controller.enqueue(chunk);
      },
    }));
    const response = new Response(body, {
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      },
    });
    return response;
  } catch {
    return new Response('Image unavailable', { status: 502 });
  }
}

function htmlResponse() {
  const randomBytes = crypto.getRandomValues(new Uint8Array(16));
  const nonce = btoa(String.fromCharCode(...randomBytes));
  const html = HTML_PARTS.join(`<script nonce="${nonce}">`);
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': `default-src 'self'; script-src 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    },
  });
}

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
    if (path === '/' || path === '/index.html') {
      return htmlResponse();
    }
    if (path === '/couple.png') return assetResponse(COUPLE_PNG, 'image/png');
    if (path === '/evil-alliance.png') return assetResponse(EVIL_ALLIANCE_PNG, 'image/png');
    if (path.startsWith('/icons/')) return iconResponse(path);
    if (path === '/api/roles') return rolesResponse(request, env, ctx);
    if (path === '/api/role-icons') return roleIconsResponse(request, env, ctx);
    if (path === '/api/role-image') return imageResponse(request);
    return new Response('Not found', { status: 404 });
  },
};
