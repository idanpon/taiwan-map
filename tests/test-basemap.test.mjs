import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { handle } from '../src/core.mjs';
import { testBasemap } from '../src/test-basemap.mjs';
import { routeFixture } from './route-ui-fixture.mjs';

const origin = 'https://example.test';
const url = path => origin + '/api/basemap/' + path;
const response = (bytes, type, statusCode = 200, headers = {}) =>
  Object.assign(Readable.from([bytes]), {statusCode, headers:{'content-type':type, ...headers}});

test('map relay requires the test environment and a live session before fetching assets', async t => {
  const {env, tokens} = await routeFixture(t);
  const headers = {cookie:'tw_session=' + tokens.editor, origin};
  const get = (path, headers) => handle(new Request(url(path), {headers}), env);
  env.AUTH_MODE = 'cookie';
  assert.equal((await get('styles/bright', headers)).status, 404);
  env.TEST_STAND = true;
  assert.equal((await get('styles/bright')).status, 401);
  assert.equal((await get('styles/bright', {...headers, origin:'https://other.example'})).status, 403);
  assert.equal((await get('unknown', headers)).status, 404);
  const logout = await handle(new Request(origin+'/api/logout', {method:'POST', headers}), env);
  assert.equal(logout.status, 200);
  assert.equal((await get('planet', headers)).status, 401);
});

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
