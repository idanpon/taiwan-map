import { randomBytes } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/database.mjs';
import { testStandMarker } from '../server/test-stand.mjs';
import { run, transaction } from '../src/sqlite.mjs';
import { seedRouteDemo } from './route-demo.mjs';

const [target, ...extra] = process.argv.slice(2);
if (!target || extra.length) throw new Error('Usage: node scripts/init-test-stand.mjs NEW_DATA_DIRECTORY');
const directory = resolve(target);
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
process.umask(0o077);
mkdirSync(directory, { mode: 0o700 });

try {
  const username = 'demo-editor';
  const password = randomBytes(24).toString('base64url');
  const { filename } = await seedRouteDemo(directory, { passwords: { editor: password } });
  const db = openDatabase(filename);
  try {
    transaction(db, () => {
      run(db, "UPDATE users SET username=?,display_name=? WHERE id='editor'", username, 'Редактор демопоездки');
      run(db, "UPDATE users SET disabled=1 WHERE id<>'editor'");
      run(db, "INSERT INTO app_meta(key,value) VALUES(?,'1')", testStandMarker);
    });
    if (db.sqlite.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
        db.sqlite.prepare('PRAGMA foreign_key_check').get()) {
      throw new Error('Synthetic trip failed SQLite integrity checks.');
    }
  } finally {
    db.close();
  }
  renameSync(filename, join(directory, 'database.sqlite'));
  writeFileSync(join(directory, 'access.txt'), username + '\n' + password + '\n', { flag: 'wx', mode: 0o600 });
  console.log('Synthetic trip ready. Initial credentials are in the private access.txt file.');
} catch (error) {
  rmSync(directory, { recursive: true });
  throw error;
}
