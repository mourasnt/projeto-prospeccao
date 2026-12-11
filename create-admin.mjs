import { join } from 'node:path';
import { createD1 } from './host/d1.mjs';
import { migrate } from './host/migrate.mjs';
import { ensureAdmin, resetAdmin } from './host/admin.mjs';

const args = process.argv.slice(2);
const flag = name => {
  const index = args.indexOf('--' + name);
  return index === -1 ? undefined : args[index + 1];
};

const reset = args.includes('--reset');
const email = flag('email') ?? process.env.ADMIN_EMAIL;
const password = flag('password') ?? process.env.ADMIN_PASSWORD;
const name = flag('name') ?? process.env.ADMIN_NAME ?? 'Administrador';
const dataDir = flag('data') ?? process.env.DATA_DIR ?? '/data';

if (!password) {
  console.error('Uso: node create-admin.mjs --email admin@exemplo.com --password "senha-com-8-ou-mais" [--name "Nome"] [--data /data]');
  console.error('Para redefinir a senha do administrador existente: node create-admin.mjs --reset --password "nova-senha"');
  process.exit(1);
}

const { DB, sqlite } = createD1(join(dataDir, 'central.db'));
try {
  await migrate(sqlite);
  const result = reset
    ? await resetAdmin(DB, { email, password })
    : await ensureAdmin(DB, { email, password, name });

  if (result.reset) console.log(`Senha redefinida para: ${result.email}`);
  else if (result.created) console.log(`Administrador criado: ${result.email}`);
  else if (result.reason === 'exists') {
    console.error('Já existe um administrador. Use --reset para redefinir a senha.');
    process.exitCode = 2;
  } else {
    console.error(reset ? 'Nenhum administrador encontrado para redefinir a senha.' : 'Informe e-mail e senha.');
    process.exitCode = 1;
  }
} catch (error) {
  console.error('Falha:', error.message);
  process.exitCode = 1;
} finally {
  try { sqlite.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* banco já fechado */ }
  sqlite.close();
}
