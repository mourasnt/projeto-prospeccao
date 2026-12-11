import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const MIGRATIONS_DIR = fileURLToPath(new URL('../drizzle/', import.meta.url));

/**
 * Aplica as migrações pendentes uma única vez, com controle em _migrations.
 * Banco já existente (criado antes desse controle) é reconhecido como atual.
 */
export async function migrate(sqlite) {
  const files = (await readdir(MIGRATIONS_DIR)).filter(name => name.endsWith('.sql')).sort();
  sqlite.exec('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');

  const recorded = new Set(sqlite.prepare('SELECT name FROM _migrations').all().map(row => row.name));
  if (!recorded.size && sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='app_users'").get()) {
    const mark = sqlite.prepare('INSERT OR IGNORE INTO _migrations (name, applied_at) VALUES (?,?)');
    for (const name of files) mark.run(name, new Date().toISOString());
    return [];
  }

  const applied = [];
  for (const name of files) {
    if (recorded.has(name)) continue;
    const sql = await readFile(new URL(`../drizzle/${name}`, import.meta.url), 'utf8');
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      sqlite.exec(sql);
      sqlite.prepare('INSERT INTO _migrations (name, applied_at) VALUES (?,?)').run(name, new Date().toISOString());
      sqlite.exec('COMMIT');
      applied.push(name);
    } catch (error) {
      try { sqlite.exec('ROLLBACK'); } catch { /* transação já encerrada */ }
      throw error;
    }
  }
  return applied;
}
