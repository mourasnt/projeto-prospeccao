const LOGO=/*LOGO*/ "";
const UI=/*UI*/ "";
const ACCOUNT=/*ACCOUNT*/ "";
/*AUTH*/
/*DOCUMENTS*/
/*OPTIONS*/
/*REPORTS*/
const OWNER='gabrielcesar062814@gmail.com';
/*PROFILE_PATCH*/
const stages=['login','app','seguro','toxicologico','treinamento'];
const json=(v,s=200)=>new Response(JSON.stringify(v),{status:s,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});

export function validate(d){
 const clean={};for(const k of ['nome','email','telefone','cpf','rg','placa','ano','tipologia','base','modalidade','cliente'])clean[k]=String(d[k]??'').trim().slice(0,150);
 clean.modalidade=normalizedModality(clean.modalidade);if(!clean.modalidade)throw Error('Selecione uma modalidade da lista.');
 clean.base=normalizedOption(clean.base,REGISTRATION_BASES);if(!clean.base)throw Error('Selecione uma cidade/base da lista.');
 clean.cliente=normalizedOption(clean.cliente,REGISTRATION_CLIENTS);if(!clean.cliente)throw Error('Selecione um cliente da lista.');
 if(clean.nome.length<5)throw Error('Informe o nome completo.');
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email))throw Error('Informe um e-mail válido.');
 clean.telefone=clean.telefone.replace(/\D/g,'');if(!/^\d{10,11}$/.test(clean.telefone))throw Error('Telefone deve conter DDD.');
 clean.cpf=clean.cpf.replace(/\D/g,'');if(clean.cpf&&!validCPF(clean.cpf))throw Error('CPF inválido.');
 clean.placa=clean.placa.toUpperCase().replace(/[^A-Z0-9]/g,'');if(!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(clean.placa))throw Error('Placa inválida.');
 if(!/^\d{4}$/.test(clean.ano)||+clean.ano<1980||+clean.ano>new Date().getUTCFullYear()+1)throw Error('Ano do veículo inválido.');
 if(!clean.base||!clean.tipologia||!clean.modalidade)throw Error('Preencha base, veículo e modalidade.');
 return clean;
}
function validCPF(c){if(!/^\d{11}$/.test(c)||/^(\d)\1+$/.test(c))return false;for(let n=9;n<11;n++){let s=0;for(let i=0;i<n;i++)s+=+c[i]*(n+1-i);if((s*10%11)%10!==+c[n])return false;}return true;}
export default {async fetch(r,env){
 const u=new URL(r.url),p=u.pathname;
 try{
  if(p==='/logo-3zx.png'&&(r.method==='GET'||r.method==='HEAD'))return new Response(r.method==='HEAD'?null:Uint8Array.from(atob(LOGO),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/png','Cache-Control':'public, max-age=3600'}});
  const currentUser=await sessionUser(r,env.DB),isAdmin=Boolean(currentUser);
  const documentResponse=await documentRoute(r,env,currentUser);if(documentResponse)return documentResponse;
  const authResponse=await authRoute(r,env.DB,currentUser);if(authResponse)return authResponse;
  const html=(body)=>new Response(body,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'self' https://chatgpt.com https://*.chatgpt.com"}});
  const accountPage=mode=>html(ACCOUNT.replace('/*ACCOUNT_MODE*/ "login"',()=>JSON.stringify(mode)));
  if(p==='/entrar')return currentUser?Response.redirect(u.origin+'/',302):accountPage('login');
  if(p==='/primeiro-acesso'){
   if(await setupAllowed(r,env.DB))return accountPage('setup');
   if(await env.DB.prepare("SELECT id FROM app_users WHERE role='admin' LIMIT 1").first())return Response.redirect(u.origin+'/entrar',302);
   return html('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Primeiro acesso 3ZX</title><body style="font:16px system-ui;padding:8%;color:#24364b"><h1>Primeiro acesso do administrador</h1><p>Apenas o proprietário pode criar o primeiro administrador. Use sua sessão de proprietário atual para definir sua senha.</p><a href="/signin-with-chatgpt?return_to=%2Fprimeiro-acesso" target="_top">Validar proprietário para definir senha</a><p>Após essa configuração, os acessos serão por e-mail e senha.</p></body></html>');
  }
  if(p==='/usuarios')return currentUser?.role==='admin'?accountPage('users'):Response.redirect(u.origin+'/entrar',302);
  if(p==='/alterar-senha')return currentUser?accountPage('password'):Response.redirect(u.origin+'/entrar',302);
  if(p==='/sair')return html('<!doctype html><html><meta charset="utf-8"><title>Saindo</title><p>Encerrando sessão…</p><script>fetch("/api/logout",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}).finally(()=>location.replace("/entrar"))</script></html>');
  if(p.startsWith('/api/')&&p!=='/api/inscricao'&&!isAdmin)return json({error:'Acesso restrito à equipe autorizada.'},403);
  if(r.method!=='GET'&&r.method!=='HEAD'){
   if(r.headers.get('origin')!==u.origin)return json({error:'Origem não autorizada.'},403);
   if(+(r.headers.get('content-length')||0)>(p==='/api/inscricao'?DOCUMENT_MAX_REQUEST:20000))return json({error:'Envio muito grande.'},413);
  }
  if(p==='/api/inscricao'&&r.method==='POST'){
   if((r.headers.get('content-type')||'').toLowerCase().startsWith('multipart/form-data')&&!await throttle(r,env.DB,'registration:'+(r.headers.get('cf-connecting-ip')||'unknown')))return json({error:'Muitos envios. Aguarde 15 minutos para tentar novamente.'},429);
   let d,files;try{const parsed=await parseRegistration(r),input=parsed.input;files=parsed.files;if(!input||input.website||input.consent!==true)throw Error('Confirme a autorização para o cadastro.');d=validate(input);}catch(e){return json({error:e.message},e.status||400);}
   const id=crypto.randomUUID(),now=new Date().toISOString();
   const record={...d,status:'PENDENTE',frete:'',contratante:'',protocolo:'NÃO',...Object.fromEntries(stages.map(k=>[k,'PENDENTE'])),created_at:now,origem:'Formulário'};
   await saveRegistration(env,id,record,files);
   return json({protocolo:id,documentos:files.length,message:'Inscrição recebida! A equipe fará a conferência do cadastro.'},201);
  }
  if(p==='/api/motoristas'&&r.method==='GET'){
   const {results}=await env.DB.prepare('SELECT id,data FROM registrations ORDER BY created_at DESC').all();
   return json(results.map(x=>{const data=JSON.parse(x.data);return {id:x.id,...data,status:data.status==='EM ANÁLISE'?'PENDENTE':data.status,modalidade:normalizedModality(data.modalidade)||data.modalidade}}));
  }
  if(p==='/api/relatorios/motoristas-ativos'&&r.method==='GET')return activeDriversReport(r,env);
  if(p.startsWith('/api/motoristas/')&&r.method==='PATCH'){
   const id=p.split('/').pop(),row=await env.DB.prepare('SELECT data FROM registrations WHERE id=?').bind(id).first();if(!row)return json({error:'Cadastro não encontrado.'},404);
   const d=JSON.parse(row.data),v=await r.json();
   try{Object.assign(d,profilePatch(d,v));}catch(e){return json({error:e.message},400);}
   for(const k of [...stages,'status'])if(k in v){const allowed=k==='status'?['PENDENTE','CONCLUIDO','REPROVADO','DESISTIU']:['PENDENTE','EM ANÁLISE','CONCLUIDO','REPROVADO'];if(!allowed.includes(v[k]))return json({error:'Status inválido.'},400);d[k]=v[k];}
   for(const k of ['frete','contratante','observacoes'])if(k in v)d[k]=String(v[k]).slice(0,2000);
   if('protocolo'in v)d.protocolo=v.protocolo==='SIM'?'SIM':'NÃO';d.updated_at=new Date().toISOString();
   await env.DB.prepare('UPDATE registrations SET data=? WHERE id=?').bind(JSON.stringify(d),id).run();return json({ok:true});
  }
  if(p.startsWith('/api/'))return json({error:'Rota não encontrada.'},404);
  if(p!=='/'&&p!=='/cadastro')return new Response('Página não encontrada',{status:404});
  if(p==='/'&&!isAdmin){if(await setupAllowed(r,env.DB))return Response.redirect(u.origin+'/primeiro-acesso',302);return Response.redirect(u.origin+'/entrar',302);}
  return new Response(currentUser?.role==='admin'?UI.replace('<!--ADMIN_NAV-->','<a class="users-nav" href="/usuarios">Usuários da equipe</a>'):UI.replace('<!--ADMIN_NAV-->',''),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'self' https://chatgpt.com https://*.chatgpt.com"}});
 }catch(e){console.error('Falha de operação',p,e.message);return json({error:e.status?e.message:'Não foi possível concluir. Tente novamente.'},e.status||500);}
}};
