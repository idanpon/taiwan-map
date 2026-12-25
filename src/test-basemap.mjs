import { get } from 'node:https';
import { fail } from './auth.mjs';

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

function download(url, options) {
  return new Promise((resolve, reject) => get(url, options, resolve).on('error', reject));
}

// Called only after a successful session check on the closed test stand.
export async function testBasemap(request, load = download) {
  const url = new URL(request.url);
  const path = url.pathname.slice('/api/basemap/'.length);
  const type = resourceType(path);
  if (!type || url.search || request.method !== 'GET') fail(404, 'Ресурс карты не найден.');
  const gzip = /(?:^|,)\s*gzip\s*(?:,|$)/i.test(request.headers.get('accept-encoding') || '');
  const signal = AbortSignal.timeout(7000);
  let upstream;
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
  }
}
