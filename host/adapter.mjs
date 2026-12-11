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
export function webRequest(req, { trustProxy = true } = {}) {
  const forwardedProto = first(req.headers['x-forwarded-proto']);
  const forwardedHost = first(req.headers['x-forwarded-host']);
  const protocol = (trustProxy && forwardedProto) || 'http';
  const host = (trustProxy && forwardedHost) || req.headers.host || 'localhost';
  const url = new URL(req.url || '/', `${protocol}://${host}`);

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
