import { Agent, get } from 'node:https';
import { fail, json } from './auth.mjs';

// Only the assets used by Bright and Fiord. No arbitrary destinations, headers
// or redirects. Keep binary tiles compressed on the way to the phone.
const source = 'https://tiles.openfreemap.org/';
const maxBytes = 4 * 1024 * 1024;
function resourceType(path) {
  if (/^(styles\/(bright|fiord)|planet)$/.test(path)) return 'application/json';
  if (/^planet\/[a-zA-Z0-9_-]{1,48}\/\d{1,2}\/\d{1,5}\/\d{1,5}\.pbf$/.test(path)) return 'application/vnd.mapbox-vector-tile';
  if (/^natural_earth\/ne2sr\/[0-6]\/\d{1,2}\/\d{1,2}\.png$/.test(path)) return 'image/png';
  if (/^fonts\/Noto%20Sans%20(Regular|Bold|Italic)\/\d{1,5}-\d{1,5}\.pbf$/.test(path)) return 'application/x-protobuf';
  if (/^sprites\/ofm_[a-f0-9]{1,32}\/ofm(@2x)?\.(json|png)$/.test(path)) return path.endsWith('.png') ? 'image/png' : 'application/json';
}

// This pool is separate from authentication, push and the rest of the API.
const agent = new Agent({ keepAlive: true, maxSockets: 8, maxFreeSockets: 4 });
function download(url, options) {
  return new Promise((resolve, reject) => get(url, { ...options, agent }, resolve).on('error', reject));
}

function budget(capacity, perSecond, now) {
  let balance = capacity, last = now();
  return (amount = 1) => {
    const time = now();
    balance = Math.min(capacity, balance + (time - last) * perSecond / 1000);
    last = time;
    if (balance < amount) return false;
    balance -= amount;
    return true;
  };
}

const busy = () => json({error: 'Слишком много запросов карты.'}, 429, {'Retry-After': '1'});
export function createBasemapRelay(load = download, now = () => performance.now()) {
  const requests = budget(240, 60, now);
  const bytes = budget(32 * 1024 * 1024, 2 * 1024 * 1024, now);
  const clients = new Map();
  let active = 0;

  return async (request, clientIp = 'unknown') => {
    const url = new URL(request.url);
    const path = url.pathname.slice('/api/basemap/'.length);
    const type = resourceType(path);
    if (!type || url.search || request.method !== 'GET') fail(404, 'Ресурс карты не найден.');
    // Allow a burst when a viewport opens. Bound the queue and address table too.
    if (active >= 48) return busy();
    const time = now();
    for (const [ip, entry] of clients) {
      if (time - entry.last < 10000) break;
      clients.delete(ip);
    }
    const take = clients.get(clientIp)?.take ?? budget(120, 16, now);
    if (!take() || !requests()) return busy();
    clients.delete(clientIp);
    if (clients.size >= 1024) clients.delete(clients.keys().next().value);
    clients.set(clientIp, { take, last: time });

    const gzip = /(?:^|,)\s*gzip\s*(?:,|$)/i.test(request.headers.get('accept-encoding') || '');
    const signal = AbortSignal.timeout(7000);
    let upstream;
    active++;
    try {
      upstream = await load(source + path, { signal, headers: { 'accept-encoding': gzip ? 'gzip' : 'identity' } });
      const h = upstream.headers;
      const encoding = h['content-encoding'];
      if (upstream.statusCode !== 200 || h['content-type']?.split(';')[0] !== type ||
          (encoding && !(encoding === 'gzip' && gzip))) throw new Error('Invalid map response');
      const chunks = [];
      let size = 0;
      for await (const chunk of upstream) {
        size += chunk.length;
        if (size > maxBytes) throw new Error('Map resource too large');
        if (!bytes(chunk.length)) return busy();
        chunks.push(chunk);
      }
      const ttl = Number(h['cache-control']?.match(/\bmax-age=(\d+)/i)?.[1] || 0);
      const remaining = Math.min(86400, ttl - Number(h.age || 0));
      return new Response(Buffer.concat(chunks), { headers: {
        'Content-Type': type,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': remaining > 0 && !/no-store|no-cache/i.test(h['cache-control']) ? 'private, max-age=' + remaining : 'no-store',
        'Vary': 'Accept-Encoding',
        ...(encoding ? { 'Content-Encoding': encoding } : {}),
      } });
    } catch {
      fail(signal.aborted ? 504 : 502, 'Основная карта недоступна.');
    } finally {
      upstream?.destroy();
      active--;
    }
  };
}

export const relayBasemap = createBasemapRelay();
