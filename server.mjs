import { startServer } from './host/app.mjs';

const dataDir = process.env.DATA_DIR || '/data';
const port = Number(process.env.PORT || 8080);

try {
  const app = await startServer({ dataDir, port });
  console.log(`Central 3ZX em http://0.0.0.0:${app.port} | dados em ${dataDir}`);
  for (const name of app.appliedMigrations) console.log(`Migração aplicada: ${name}`);
  if (app.admin.created) console.log(`Administrador criado: ${app.admin.email}`);
  else if (app.admin.reason === 'missing') {
    console.warn('Nenhum administrador existe. Defina ADMIN_EMAIL e ADMIN_PASSWORD ou rode: node create-admin.mjs');
  }

  let closing = false;
  const shutdown = async signal => {
    if (closing) return;
    closing = true;
    console.log(`Encerrando (${signal})…`);
    try { await app.close(); process.exit(0); } catch { process.exit(1); }
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', error => console.error('Promessa não tratada:', error));
} catch (error) {
  console.error('Não foi possível iniciar:', error);
  process.exit(1);
}
