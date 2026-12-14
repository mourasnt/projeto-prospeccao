import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createD1 } from './d1.mjs';
import { createBucket } from './bucket.mjs';
import { migrate } from './migrate.mjs';
import { ensureAdmin } from './admin.mjs';
import { webRequest, writeResponse, applyBasePath } from './adapter.mjs';

export async function startServer({
  dataDir,
  port = Number(process.env.PORT || 8080),
  host = process.env.HOST || '0.0.0.0',
  adminEmail = process.env.ADMIN_EMAIL,
  adminPassword = process.env.ADMIN_PASSWORD,
  adminName = process.env.ADMIN_NAME,
  basePath = process.env.BASE_PATH || '',
  publicOrigin = process.env.PUBLIC_ORIGIN || '',
  trustProxy = process.env.TRUST_PROXY !== '0',
  workerPath
} = {}) {
  if (!dataDir) throw new Error('dataDir é obrigatório.');
  if (basePath && (!basePath.startsWith('/') || basePath.endsWith('/'))) {
    throw new Error('BASE_PATH deve começar com "/" e não terminar com "/" (ex.: /prospeccao).');
  }
  if (publicOrigin) {
    let parsed;
    try { parsed = new URL(publicOrigin); } catch { parsed = null; }
    if (!parsed || !/^https?:$/.test(parsed.protocol) || parsed.pathname !== '/' || parsed.search || parsed.hash) {
      throw new Error('PUBLIC_ORIGIN deve ser uma origem http(s) sem caminho (ex.: https://prospeccao.3zx.com.br).');
    }
    publicOrigin = parsed.origin;
  }

  await mkdir(dataDir, { recursive: true });
  const { DB, sqlite } = createD1(join(dataDir, 'central.db'));
  const appliedMigrations = await migrate(sqlite);
  const admin = await ensureAdmin(DB, { email: adminEmail, password: adminPassword, name: adminName });

  const { default: worker } = await import(workerPath || '../dist/server/index.js');
  const env = { DB, BUCKET: createBucket(join(dataDir, 'documentos')) };
  const context = {
    waitUntil(promise) { Promise.resolve(promise).catch(error => console.error('Tarefa em segundo plano falhou:', error)); },
    passThroughOnException() {}
  };

  const server = createServer(async (req, res) => {
    if (req.url === '/healthz' || req.url === '/health') {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      res.end('ok');
      return;
    }
    try {
      const request = webRequest(req, { trustProxy, publicOrigin });
      const response = await worker.fetch(request, env, context);
      writeResponse(res, await applyBasePath(response, basePath, new URL(request.url).origin), request.method);
    } catch (error) {
      console.error('Falha ao processar', req.url, error);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Falha interna.' }));
    }
  });
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 70000;

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => { server.off('error', reject); resolve(); });
  });
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;

  return {
    server,
    port: actualPort,
    url: `http://127.0.0.1:${actualPort}`,
    admin,
    appliedMigrations,
    async close() {
      await new Promise(resolve => server.close(resolve));
      try { sqlite.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* banco já fechado */ }
      sqlite.close();
    }
  };
}
