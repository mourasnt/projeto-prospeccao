const OWNER_EMAIL='gabrielcesar062814@gmail.com';
const encoder=new TextEncoder();
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const randomHex=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const digest=async value=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value))));
const AUTH_COOKIE='__Host-3zx-session';
const sessionCookie=(value,age)=>`${AUTH_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
function validPassword(password){if(typeof password!=='string'||password.length<8||password.length>128)throw Error('Use uma senha com 8 a 128 caracteres.');return password}
async function passwordHash(password,salt){const key=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits']);return hex(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',salt:encoder.encode(salt),iterations:100000,hash:'SHA-256'},key,256)))}
function equalHashes(a,b){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0}
const publicUser=user=>({id:user.id,name:user.name,email:user.email,role:user.role,active:Boolean(user.active),created_at:user.created_at});
const authJson=(data,status=200,cookie)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...(cookie?{'Set-Cookie':cookie}:{})}});
async function startSession(db,id){const raw=randomHex(),hash=await digest(raw);await db.prepare('INSERT INTO app_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').bind(hash,id,Date.now()+43200000).run();return sessionCookie(raw,43200)}
export async function sessionUser(request,db){const raw=(request.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(AUTH_COOKIE+'='))?.slice(AUTH_COOKIE.length+1);if(!raw||!/^[a-f0-9]{64}$/.test(raw))return null;const user=await db.prepare('SELECT u.* FROM app_sessions s JOIN app_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.active=1').bind(await digest(raw),Date.now()).first();return user?publicUser(user):null}
export async function setupAllowed(request,db){if(!request.headers.get('oai-authenticated-user-id')||request.headers.get('oai-authenticated-user-email')?.toLowerCase()!==OWNER_EMAIL)return false;return !await db.prepare("SELECT id FROM app_users WHERE role='admin' LIMIT 1").first()}
async function throttle(request,db,email){const now=Date.now();for(const key of [await digest('email:'+email),await digest('ip:'+(request.headers.get('cf-connecting-ip')||'unknown'))]){await db.prepare('INSERT INTO app_auth_limits (key,attempts,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN expires_at<? THEN 1 ELSE attempts+1 END,expires_at=CASE WHEN expires_at<? THEN excluded.expires_at ELSE expires_at END').bind(key,now+900000,now,now).run();const row=await db.prepare('SELECT attempts FROM app_auth_limits WHERE key=?').bind(key).first();if(row.attempts>(key===await digest('email:'+email)?10:50))return false}return true}
export async function authRoute(request,db,user){
 const path=new URL(request.url).pathname;
 if(path==='/api/session'&&request.method==='GET')return authJson({user});
 if(path==='/api/users'&&request.method==='GET'){if(user?.role!=='admin')return authJson({error:'Acesso exclusivo do administrador.'},403);const {results}=await db.prepare('SELECT id,name,email,role,active,created_at FROM app_users ORDER BY created_at').all();return authJson(results.map(publicUser))}
 if(!['/api/login','/api/setup','/api/logout','/api/users','/api/change-password'].includes(path)&&!path.startsWith('/api/users/'))return null;
 if(!['POST','PATCH'].includes(request.method))return authJson({error:'Método não permitido.'},405);
 if(request.headers.get('origin')!==new URL(request.url).origin)return authJson({error:'Origem não autorizada.'},403);
 let input;try{const raw=await request.text();if(raw.length>20000)return authJson({error:'Envio muito grande.'},413);input=raw?JSON.parse(raw):{};if(!input||Array.isArray(input)||typeof input!=='object')throw Error()}catch{return authJson({error:'Dados inválidos.'},400)}
 if(path==='/api/logout'){const raw=(request.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(AUTH_COOKIE+'='))?.slice(AUTH_COOKIE.length+1);if(raw)await db.prepare('DELETE FROM app_sessions WHERE token_hash=?').bind(await digest(raw)).run();return authJson({ok:true},200,sessionCookie('',0))}
 if(path==='/api/login'){
  const email=String(input.email||'').trim().toLowerCase();if(!await throttle(request,db,email))return authJson({error:'Muitas tentativas. Aguarde 15 minutos.'},429);
  const found=await db.prepare('SELECT * FROM app_users WHERE email=?').bind(email).first();
  const password=typeof input.password==='string'?input.password:'';
  const actual=await passwordHash(password.slice(0,128),found?.password_salt||'dummy-salt-for-unknown-user');
  if(password.length>128||!found||!found.active||!equalHashes(actual,found.password_hash))return authJson({error:'E-mail ou senha inválidos.'},401);
  return authJson({user:publicUser(found)},200,await startSession(db,found.id));
 }
 if(path==='/api/setup'){
  if(!await setupAllowed(request,db))return authJson({error:'Primeiro acesso disponível apenas para o proprietário, antes de existir um administrador.'},403);
  try{validPassword(input.password)}catch(e){return authJson({error:e.message},400)}
  const id=crypto.randomUUID(),salt=randomHex(),hash=await passwordHash(input.password,salt),name=String(input.name||'Gabriel Cesar').trim().slice(0,100);
  const result=await db.prepare("INSERT INTO app_users (id,name,email,password_hash,password_salt,role,active,created_at) SELECT ?,?,?,?,?,'admin',1,? WHERE NOT EXISTS (SELECT 1 FROM app_users WHERE role='admin')").bind(id,name,OWNER_EMAIL,hash,salt,new Date().toISOString()).run();
  if(!result.meta?.changes)return authJson({error:'O administrador já foi configurado.'},409);
  return authJson({ok:true},201,await startSession(db,id));
 }
 if(path==='/api/change-password'){
  if(request.method!=='POST')return authJson({error:'Método não permitido.'},405);
  if(!user)return authJson({error:'Entre na sua conta para alterar a senha.'},401);
  if(!await throttle(request,db,'change-password:'+user.id))return authJson({error:'Muitas tentativas. Aguarde 15 minutos.'},429);
  const current=typeof input.currentPassword==='string'?input.currentPassword:'';
  if(!current||current.length>128)return authJson({error:'Informe sua senha atual.'},400);
  try{validPassword(input.newPassword)}catch(e){return authJson({error:e.message},400)}
  if(input.newPassword!==input.confirmPassword)return authJson({error:'A confirmação da nova senha não confere.'},400);
  if(current===input.newPassword)return authJson({error:'A nova senha deve ser diferente da atual.'},400);
  const stored=await db.prepare('SELECT password_hash,password_salt FROM app_users WHERE id=? AND active=1').bind(user.id).first();
  if(!stored||!equalHashes(await passwordHash(current,stored.password_salt),stored.password_hash))return authJson({error:'Senha atual incorreta.'},403);
  const salt=randomHex(),hash=await passwordHash(input.newPassword,salt);
  const results=await db.batch([
   db.prepare('UPDATE app_users SET password_hash=?,password_salt=? WHERE id=? AND password_hash=? AND active=1').bind(hash,salt,user.id,stored.password_hash),
   db.prepare('DELETE FROM app_sessions WHERE user_id=?').bind(user.id)
  ]);
  if(!results[0].meta?.changes)return authJson({error:'Seu acesso mudou. Entre novamente para continuar.'},409,sessionCookie('',0));
  return authJson({ok:true,message:'Senha alterada. Entre novamente com a nova senha.'},200,sessionCookie('',0));
 }
 if(user?.role!=='admin')return authJson({error:'Acesso exclusivo do administrador.'},403);
 if(path==='/api/users'&&request.method==='POST'){
  const name=String(input.name||'').trim(),email=String(input.email||'').trim().toLowerCase();
  if(name.length<2||name.length>100||email.length>150||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return authJson({error:'Informe nome e e-mail válidos.'},400);
  try{validPassword(input.password)}catch(e){return authJson({error:e.message},400)}
  if(await db.prepare('SELECT id FROM app_users WHERE email=?').bind(email).first())return authJson({error:'Este e-mail já está cadastrado.'},409);
  const id=crypto.randomUUID(),salt=randomHex();await db.prepare("INSERT INTO app_users (id,name,email,password_hash,password_salt,role,active,created_at) VALUES (?,?,?,?,?,'operator',1,?)").bind(id,name,email,await passwordHash(input.password,salt),salt,new Date().toISOString()).run();return authJson({ok:true,id},201);
 }
 if(path.startsWith('/api/users/')&&request.method==='PATCH'){
  const id=path.split('/').pop(),target=await db.prepare('SELECT id,role FROM app_users WHERE id=?').bind(id).first();
  if(!target)return authJson({error:'Usuário não encontrado.'},404);
  if(target.role==='admin')return authJson({error:'O administrador não pode ser desativado ou alterado por esta tela.'},400);
  const tasks=[];
  if('active' in input){if(typeof input.active!=='boolean')return authJson({error:'Situação inválida.'},400);tasks.push(db.prepare('UPDATE app_users SET active=? WHERE id=?').bind(input.active?1:0,id))}
  if('password' in input){try{validPassword(input.password)}catch(e){return authJson({error:e.message},400)}const salt=randomHex();tasks.push(db.prepare('UPDATE app_users SET password_hash=?,password_salt=? WHERE id=?').bind(await passwordHash(input.password,salt),salt,id))}
  if(!tasks.length)return authJson({error:'Nenhuma alteração informada.'},400);
  tasks.push(db.prepare('DELETE FROM app_sessions WHERE user_id=?').bind(id));await db.batch(tasks);return authJson({ok:true});
 }
 return authJson({error:'Rota não encontrada.'},404);
}
