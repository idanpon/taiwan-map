import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const testStandMarker = 'route_acceptance_fixture';

export function assertTestStandStorage(databasePath, documentRoot) {
  if (realpathSync(documentRoot) !== join(realpathSync(dirname(databasePath)), 'documents')) {
    throw new Error('Test stand documents must live beside its SQLite database.');
  }
  const sqlite = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const hasMeta = sqlite.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='app_meta'").get();
    if (!hasMeta || !sqlite.prepare("SELECT 1 FROM app_meta WHERE key=? AND value='1'").get(testStandMarker)) {
      throw new Error('Test stand requires a separately initialized synthetic database.');
    }
  } finally {
    sqlite.close();
  }
}

export function testStandPage(html) {
  const label = '<span class="test-stand-label">Тестовый стенд</span>';
  return html
    .replace('</title>', ' · Тестовый стенд</title>')
    .replace('<div class="login-copy">', '<div class="login-copy">' + label)
    .replace('<div class="top-actions">', label + '<div class="top-actions">')
    .replace('<p class="login-foot">ТАЙВАНЬ <span>29 ДЕК — 09 ЯНВ</span></p>', '<p class="login-foot">Демопоездка</p>');
}
