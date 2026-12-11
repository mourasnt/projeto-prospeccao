import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';

async function toBuffer(data) {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof Uint8Array) return Buffer.from(data);
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data));
  if (typeof data === 'string') return Buffer.from(data);
  if (data && typeof data.arrayBuffer === 'function') return Buffer.from(await data.arrayBuffer());
  throw new TypeError('Conteúdo de arquivo não suportado.');
}

/**
 * Adaptador da API do Cloudflare R2 sobre o disco local.
 * Cobre put/get/delete usados pelos anexos.
 */
export function createBucket(directory) {
  const base = resolve(directory);

  function pathFor(key) {
    if (typeof key !== 'string' || !key || key.includes('\0')) throw new Error('Chave de armazenamento inválida.');
    const path = resolve(base, key);
    if (path !== base && !path.startsWith(base + sep)) throw new Error('Chave de armazenamento inválida.');
    return path;
  }

  return {
    async put(key, data) {
      const path = pathFor(key);
      await mkdir(dirname(path), { recursive: true });
      const temporary = `${path}.${randomUUID()}.tmp`;
      await writeFile(temporary, await toBuffer(data));
      await rename(temporary, path);
    },
    async get(key) {
      try {
        return { body: await readFile(pathFor(key)) };
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },
    async delete(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) await rm(pathFor(key), { force: true });
    }
  };
}
