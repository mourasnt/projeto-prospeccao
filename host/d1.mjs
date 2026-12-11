import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const meta = result => ({ changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) });

/**
 * Adaptador da API do Cloudflare D1 sobre o SQLite nativo do Node.
 * Cobre o que a aplicação usa: prepare/bind/first/all/run/batch.
 */
export function createD1(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const sqlite = new DatabaseSync(file);
  sqlite.exec('PRAGMA journal_mode = WAL');
  sqlite.exec('PRAGMA synchronous = NORMAL');
  sqlite.exec('PRAGMA busy_timeout = 5000');

  function prepare(sql) {
    const statement = sqlite.prepare(sql);
    let values = [];
    const query = {
      bind(...params) { values = params; return query; },
      async first(column) {
        const row = statement.get(...values) ?? null;
        if (row && column !== undefined) return row[column] ?? null;
        return row;
      },
      async all() { return { results: statement.all(...values), success: true, meta: {} }; },
      async run() { return { success: true, meta: meta(statement.run(...values)) }; },
      runSync() { return statement.run(...values); }
    };
    return query;
  }

  const DB = {
    prepare,
    async batch(queries) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const results = queries.map(query => meta(query.runSync()));
        sqlite.exec('COMMIT');
        return results.map(result => ({ success: true, meta: result }));
      } catch (error) {
        try { sqlite.exec('ROLLBACK'); } catch { /* transação já encerrada */ }
        throw error;
      }
    },
    async exec(sql) { sqlite.exec(sql); }
  };

  return { DB, sqlite };
}
