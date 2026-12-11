import { pbkdf2Sync, randomBytes } from 'node:crypto';

export function validPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new Error('Use uma senha com 8 a 128 caracteres.');
  }
  return password;
}

/** Mesmo formato usado pela aplicação: PBKDF2-SHA256, 100.000 iterações, 32 bytes. */
export function hashPassword(password) {
  const salt = randomBytes(32).toString('hex');
  const hash = pbkdf2Sync(password, salt, 100000, 32, 'sha256').toString('hex');
  return { salt, hash };
}

export async function ensureAdmin(DB, { email, password, name } = {}) {
  const existing = await DB.prepare("SELECT id FROM app_users WHERE role='admin' LIMIT 1").first();
  if (existing) return { created: false, reason: 'exists' };
  if (!email || !password) return { created: false, reason: 'missing' };

  const normalized = String(email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) || normalized.length > 150) {
    throw new Error('Informe um e-mail válido para o administrador.');
  }
  validPassword(password);

  const { salt, hash } = hashPassword(password);
  const id = crypto.randomUUID();
  const label = String(name || 'Administrador').trim().slice(0, 100) || 'Administrador';
  const result = await DB.prepare("INSERT INTO app_users (id,name,email,password_hash,password_salt,role,active,created_at) SELECT ?,?,?,?,?,'admin',1,? WHERE NOT EXISTS (SELECT 1 FROM app_users WHERE role='admin')")
    .bind(id, label, normalized, hash, salt, new Date().toISOString())
    .run();
  if (!result.meta?.changes) return { created: false, reason: 'exists' };
  return { created: true, id, email: normalized };
}

/** Redefine a senha do administrador (primeiro admin ou o e-mail informado) e revoga sessões. */
export async function resetAdmin(DB, { email, password } = {}) {
  validPassword(password);
  const normalized = email ? String(email).trim().toLowerCase() : null;
  const target = normalized
    ? await DB.prepare("SELECT id,email FROM app_users WHERE role='admin' AND email=?").bind(normalized).first()
    : await DB.prepare("SELECT id,email FROM app_users WHERE role='admin' LIMIT 1").first();
  if (!target) return { reset: false, reason: 'missing' };

  const { salt, hash } = hashPassword(password);
  await DB.prepare('UPDATE app_users SET password_hash=?, password_salt=? WHERE id=?').bind(hash, salt, target.id).run();
  await DB.prepare('DELETE FROM app_sessions WHERE user_id=?').bind(target.id).run();
  return { reset: true, email: target.email };
}
