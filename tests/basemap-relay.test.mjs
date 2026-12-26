import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { handle } from '../src/core.mjs';
import { createBasemapRelay } from '../src/basemap-relay.mjs';
const testBasemap = (req, load) => createBasemapRelay(load)(req);

const origin = 'https://example.test';
const url = path => origin + '/api/basemap/' + path;
const response = (bytes, type, statusCode = 200, headers = {}) =>
  Object.assign(Readable.from([typeof bytes==='string'?Buffer.from(bytes):bytes]), {statusCode, headers:{'content-type':type, ...headers}});

test('both themes, vector, relief, symbols and labels use fixed URLs without forwarding personal headers', async () => {
  const data = gzipSync(Buffer.from('sample'));
  for (const [path, type] of [
    ['styles/bright','application/json'],['styles/fiord','application/json'],['planet','application/json'],
    ['planet/20261220_080001_pt/6/53/27.pbf','application/vnd.mapbox-vector-tile'],
    ['natural_earth/ne2sr/6/53/27.png','image/png'],
    ['sprites/ofm_f384/ofm@2x.png','image/png'],['sprites/ofm_f384/ofm.json','application/json'],
    ['fonts/Noto%20Sans%20Regular/0-255.pbf','application/x-protobuf']
  ]) {
    let outbound;
    const req = new Request(url(path), {headers:{cookie:'private',authorization:'private','accept-encoding':'br, gzip'}});
    const result = await testBasemap(req, async (address, options)=>{
      outbound = {address,headers:options.headers};
      return response(data, type, 200, {'content-encoding':'gzip','cache-control':'max-age=3600, public',age:'20','set-cookie':'upstream'});
    });
    assert.deepEqual(outbound,{address:'https://tiles.openfreemap.org/'+path,headers:{'accept-encoding':'gzip'}});
    assert.equal(result.headers.get('cache-control'),'private, max-age=3580');
    assert.equal(result.headers.get('content-encoding'),'gzip');
    assert.equal(result.headers.get('set-cookie'),null);
    assert.deepEqual(Buffer.from(await result.arrayBuffer()),data);
  }
});

test('relay rejects unsupported paths and methods locally and fails closed on upstream errors', async () => {
  let calls = 0;
  for (const [path,method] of [['styles/bright?theme=other','GET'],['unknown','GET'],['styles/fiord','POST'],['planet','HEAD']]) {
    await assert.rejects(testBasemap(new Request(url(path),{method}),()=>calls++),{status:404});
  }
  assert.equal(calls,0);
  for (const upstream of [response('','application/json',302),response('x','text/html'),
    response(Buffer.alloc(4194305),'application/json')]){
    await assert.rejects(testBasemap(new Request(url('planet')),async()=>upstream),{status:502});
    assert.equal(upstream.destroyed,true);
  }
});

test('public relay is scoped to the Pages origin and independent of private sessions', async () => {
  const page = 'https://pages.example';
  const env = { DB: {}, APP_ORIGIN: origin, FRONTEND_ORIGIN: page, AUTH_MODE: 'bearer' };
  const get = (path, headers) => handle(new Request(url(path), {headers}), env);
  assert.equal((await get('styles/bright')).status, 403);
  assert.equal((await get('styles/bright', {origin})).status, 403);
  assert.equal((await get('styles/bright', {origin:'https://other.example'})).status, 403);
  for (const headers of [{origin:page}, {origin:page,authorization:'Bearer unused'}]) {
    const result = await get('unknown',headers);
    assert.equal(result.status,404);
    assert.equal(result.headers.get('access-control-allow-origin'),page);
    assert.equal(result.headers.has('access-control-allow-credentials'),false);
  }
  assert.equal((await handle(new Request(origin+'/api/data',{headers:{origin:page}}),env)).status,401);
  env.TEST_STAND = true;
  assert.equal((await get('styles/bright',{origin:page})).status,401);
});

test('burst and sustained limits apply per address and globally, then recover without a restart', async () => {
  let time=0, calls=0;
  const req = new Request(url('planet'));
  const serve = createBasemapRelay(async () => { calls++; return response('{}','application/json'); }, () => time);
  for (const ip of ['a','b']) {
    for(let i=0;i<120;i++) assert.equal((await serve(req,ip)).status,200);
    const busy = await serve(req,ip);
    assert.equal(busy.status,429);
    assert.equal(busy.headers.get('retry-after'),'1');
  }
  assert.equal((await serve(req,'c')).status,429);
  assert.equal(calls,240);
  time += 1000;
  for(let i=0;i<16;i++) assert.equal((await serve(req,'b')).status,200);
  assert.equal((await serve(req,'b')).status,429);
  assert.equal((await serve(req,'c')).status,200);
  time += 10000;
  assert.equal((await serve(req,'b')).status,200);
});

test('bounded queue and transfer budget recover after load drops', async () => {
  let time=0, release;
  const wait = new Promise(resolve=>{release=resolve});
  const req = new Request(url('planet'));
  const serve = createBasemapRelay(async()=>{ await wait; return response('{}','application/json'); });
  const pending = Array.from({length:48},()=>serve(req));
  assert.equal((await serve(req)).status,429);
  release();
  assert.ok((await Promise.all(pending)).every(r=>r.status===200));
  assert.equal((await serve(req)).status,200);
  const bytes = Buffer.alloc(4*1024*1024);
  const large = createBasemapRelay(async()=>response(bytes,'application/json'),()=>time);
  for(let i=0;i<8;i++) assert.equal((await large(req)).status,200);
  assert.equal((await large(req,'another')).status,429);
  time += 2000;
  assert.equal((await large(req)).status,200);
});
