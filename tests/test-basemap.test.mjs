import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/core.mjs';
import { routeFixture } from './route-ui-fixture.mjs';

const origin = 'https://example.test';
const url = path => origin + '/api/basemap/' + path;
test('closed stand requires a live session for map files, including after logout', async t => {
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
