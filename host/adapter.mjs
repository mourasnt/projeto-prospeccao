import { Readable } from 'node:stream';

const HOP_BY_HOP = new Set([
  'host', 'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade'
]);

const first = value => Array.isArray(value) ? value[0] : value?.split(',')[0]?.trim();

/**
 * Converte a requisição do Node em uma Request padrão (Web API).
 * Atrás do Traefik, o endereço público vem de X-Forwarded-* para que as
 * verificações de Origin e os redirects usem https://dominio corretamente.
 */
export function webRequest(req, { trustProxy = true, publicOrigin = '' } = {}) {
  const forwardedProto = first(req.headers['x-forwarded-proto']);
  const forwardedHost = first(req.headers['x-forwarded-host']);
  const protocol = (trustProxy && forwardedProto) || 'http';
  const host = (trustProxy && forwardedHost) || req.headers.host || 'localhost';
  // PUBLIC_ORIGIN: quando o proxy (LB/túnel) troca o Host, o endereço público
  // continua sendo o do navegador — é ele que a checagem de Origin e os
  // redirects precisam usar.
  const url = new URL(req.url || '/', publicOrigin || `${protocol}://${host}`);

  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined || HOP_BY_HOP.has(name)) continue;
    if (Array.isArray(value)) for (const item of value) headers.append(name, item);
    else headers.set(name, value);
  }

  if (trustProxy) {
    const ip = first(req.headers['x-forwarded-for']) || first(req.headers['x-real-ip']);
    if (ip) headers.set('cf-connecting-ip', ip);
  }

  const method = (req.method || 'GET').toUpperCase();
  const init = { method, headers };
  if (method !== 'GET' && method !== 'HEAD') {
    init.body = Readable.toWeb(req);
    init.duplex = 'half';
  }
  return new Request(url, init);
}

/**
 * Caminhos internos que podem aparecer em strings do HTML ("/api/...", '/entrar').
 * A reescrita é feita por prefixo conhecido de propósito: um replace genérico de
 * `'/'` corromperia expressões como `'/api/motoristas/'+id+'/documentos'`.
 */
const IN_APP_PATHS = [
  'api/', 'entrar', 'cadastro', 'usuarios', 'alterar-senha', 'sair', 'primeiro-acesso', 'logo-3zx.png'
];

function prefixHtml(html, basePath) {
  let out = html;
  for (const path of IN_APP_PATHS) {
    out = out.split(`"/${path}`).join(`"${basePath}/${path}`).split(`'/${path}`).join(`'${basePath}/${path}`);
  }
  return out;
}

/**
 * Publicação em subcaminho (padrão dash-distribuicao: Host + PathPrefix + stripprefix).
 * O Traefik remove o prefixo antes do container; aqui reescrevemos o que volta:
 * redirects (Location), o HTML embutido e as URLs de download em JSON.
 */
export async function applyBasePath(response, basePath, origin = '') {
  if (!basePath) return response;

  const headers = new Headers(response.headers);
  const location = headers.get('location');
  let path = null;
  if (location && location.startsWith('/')) path = location;
  else if (location && origin && location.startsWith(origin + '/')) path = location.slice(origin.length);
  if (path && !path.startsWith(basePath + '/') && path !== basePath) headers.set('location', origin + basePath + path);

  const type = (headers.get('content-type') || '').toLowerCase();
  if (type.startsWith('text/html')) {
    const body = prefixHtml(await response.text(), basePath);
    headers.set('content-length', String(Buffer.byteLength(body)));
    return new Response(body, { status: response.status, headers });
  }
  if (type.startsWith('application/json')) {
    let body = await response.text();
    body = body.split('"/api/documentos/').join(`"${basePath}/api/documentos/`);
    headers.set('content-length', String(Buffer.byteLength(body)));
    return new Response(body, { status: response.status, headers });
  }
  return new Response(response.body, { status: response.status, headers });
}

export function writeResponse(res, response, method = 'GET') {
  const headers = {};
  for (const [name, value] of response.headers) {
    if (name === 'set-cookie' || name === 'transfer-encoding' || name === 'connection') continue;
    headers[name] = value;
  }
  const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  if (cookies.length) headers['set-cookie'] = cookies;

  res.writeHead(response.status, headers);
  if (method === 'HEAD' || !response.body) { res.end(); return; }

  const stream = Readable.fromWeb(response.body);
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}
