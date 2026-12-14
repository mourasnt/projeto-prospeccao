import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from './host/app.mjs';

const admin = { email: 'admin@example.com', password: 'Senha-teste-1234', name: 'Admin Teste' };
const valid = {
  nome: 'Motorista Teste', email: 'teste@example.com', telefone: '11999999999',
  placa: 'ABC1D23', ano: '2020', base: 'GUARULHOS', tipologia: 'VAN',
  modalidade: 'FIRST MILE', cliente: 'AMAZON', consent: true
};

async function boot(overrides = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'central3zx-'));
  const app = await startServer({
    dataDir, port: 0,
    adminEmail: admin.email, adminPassword: admin.password, adminName: admin.name,
    ...overrides
  });
  return { app, dataDir };
}

const sessionCookie = response => {
  const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  const raw = cookies[0] || response.headers.get('set-cookie');
  assert.ok(raw, 'resposta deve definir o cookie de sessão');
  return raw.split(';')[0];
};

async function login(base) {
  const response = await fetch(base + '/api/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ email: admin.email, password: admin.password })
  });
  assert.equal(response.status, 200, await response.clone().text());
  return sessionCookie(response);
}

function json(base, path, method, body, cookie) {
  return fetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      origin: base,
      ...(cookie ? { cookie } : {})
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

test('servidor próprio autentica o administrador, bloqueia origem externa e recebe inscrição', async () => {
  const { app, dataDir } = await boot();
  try {
    assert.equal((await fetch(app.url + '/healthz')).status, 200);
    assert.equal((await fetch(app.url + '/entrar')).status, 200);
    assert.equal((await fetch(app.url + '/cadastro')).status, 200);

    const cookie = await login(app.url);
    let response = await json(app.url, '/api/motoristas', 'GET', undefined, cookie);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), []);

    response = await fetch(app.url + '/api/inscricao', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://externo.test' },
      body: JSON.stringify(valid)
    });
    assert.equal(response.status, 403);

    response = await fetch(app.url + '/api/inscricao', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: app.url },
      body: JSON.stringify(valid)
    });
    assert.equal(response.status, 201, await response.clone().text());

    response = await json(app.url, '/api/motoristas', 'GET', undefined, cookie);
    const rows = await response.json();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].nome, 'Motorista Teste');
  } finally {
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('publicação em subcaminho reescreve links, redirects e preserva binários', async () => {
  const { app, dataDir } = await boot({ basePath: '/prospeccao' });
  try {
    const cookie = await login(app.url);

    let response = await fetch(app.url + '/entrar');
    const loginHtml = await response.text();
    assert.match(loginHtml, /="\/prospeccao\/logo-3zx\.png/);
    assert.match(loginHtml, /'\/prospeccao\/api\//);

    response = await fetch(app.url + '/', { redirect: 'manual' });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), app.url + '/prospeccao/entrar');

    response = await json(app.url, '/api/motoristas', 'GET', undefined, cookie);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), []);

    response = await fetch(app.url + '/logo-3zx.png');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/png');
    const logo = new Uint8Array(await response.arrayBuffer());
    assert.equal(logo[0], 137);
    assert.equal(logo[1], 80);

    response = await json(app.url, '/api/inscricao', 'POST', valid);
    assert.equal(response.status, 201);

    // O rewriter de HTML não pode tocar em literais que só começam com "/"
    // (ex.: ...+'/documentos'), senão o download de anexos quebra.
    response = await fetch(app.url + '/', { headers: { cookie } });
    const appHtml = await response.text();
    assert.match(appHtml, /api\('\/prospeccao\/api\/motoristas\/'\+encodeURIComponent\(id\)\+'\/documentos'\)/);
  } finally {
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('proxy que troca o Host: PUBLIC_ORIGIN mantém a checagem de origem e os redirects', async () => {
  const { app, dataDir } = await boot({ publicOrigin: 'https://prospeccao.3zx.com.br' });
  const proxyHeaders = { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'origin-a.3zx.com.br' };
  try {
    let response = await fetch(app.url + '/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://prospeccao.3zx.com.br', ...proxyHeaders },
      body: JSON.stringify({ email: admin.email, password: admin.password })
    });
    assert.equal(response.status, 200, await response.clone().text());

    response = await fetch(app.url + '/', { redirect: 'manual', headers: proxyHeaders });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), 'https://prospeccao.3zx.com.br/entrar');
  } finally {
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('anexos são gravados no disco e sobrevivem ao reinício do container', async () => {
  const { app, dataDir } = await boot();
  const pdf = new TextEncoder().encode('%PDF-1.4\nDocumento de teste\n%%EOF');
  try {
    const cookie = await login(app.url);
    const form = new FormData();
    for (const [key, value] of Object.entries(valid)) form.set(key, String(value));
    form.append('document_cnh', new File([pdf], 'cnh.pdf', { type: 'application/pdf' }));

    let response = await fetch(app.url + '/api/inscricao', {
      method: 'POST',
      headers: { origin: app.url },
      body: form
    });
    assert.equal(response.status, 201, await response.clone().text());
    const { protocolo } = await response.json();

    response = await json(app.url, `/api/motoristas/${protocolo}/documentos`, 'GET', undefined, cookie);
    assert.equal(response.status, 200);
    const documents = await response.json();
    assert.equal(documents.length, 1);

    const stored = await readFile(join(dataDir, 'documentos', 'registrations', protocolo, documents[0].id));
    assert.deepEqual(new Uint8Array(stored), pdf);

    await app.close();

    const restarted = await startServer({
      dataDir, port: 0,
      adminEmail: admin.email, adminPassword: admin.password, adminName: admin.name
    });
    try {
      assert.equal(restarted.admin.reason, 'exists');
      assert.deepEqual(restarted.appliedMigrations, []);
      const newCookie = await login(restarted.url);
      response = await json(restarted.url, `/api/motoristas/${protocolo}/documentos`, 'GET', undefined, newCookie);
      assert.equal(response.status, 200);
      const [document] = await response.json();
      response = await fetch(restarted.url + document.url, { headers: { cookie: newCookie } });
      assert.equal(response.status, 200);
      assert.deepEqual(new Uint8Array(await response.arrayBuffer()), pdf);
    } finally {
      await restarted.close();
    }
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
