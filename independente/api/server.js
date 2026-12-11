import {profilePatch} from '../profile-patch.mjs';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {validate} from '../validation.mjs';
const stages=['login','app','seguro','toxicologico','treinamento'];
const statuses=['PENDENTE','EM ANÁLISE','CONCLUIDO','REPROVADO'];
const login=`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Entrar • 3ZX</title><style>body{font:16px system-ui;background:#f4f6fa;color:#102a3a;max-width:420px;margin:10vh auto;padding:24px}input,button{box-sizing:border-box;width:100%;padding:14px;margin:8px 0;border:1px solid #ccd7df;border-radius:8px}button{background:#087f73;color:white}a{color:#087f73}</style><h1>3ZX • Acesso à equipe</h1><form id="login"><label>E-mail<input name="email" type="email" autocomplete="username" required></label><label>Senha<input name="password" type="password" autocomplete="current-password" required></label><button>Entrar</button><p id="error" role="alert"></p></form><a href="/cadastro">Sou motorista: preencher inscrição</a><script>document.getElementById('login').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;try{const r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});const data=await r.json();if(!r.ok)throw Error(data.error);location.href='/'}catch(err){document.getElementById('error').textContent=err.message}finally{button.disabled=false}};</script></html>`;
export function createHandler({request=fetch,readUI=()=>readFile(new URL('../ui.html',import.meta.url),'utf8'),config=process.env}={}){
 return async function handler(req,res){
  const send=(code,data,type='application/json')=>{res.statusCode=code;res.setHeader('Content-Type',type+'; charset=utf-8');res.end(type==='application/json'?JSON.stringify(data):data)};
  const redirect=path=>{res.statusCode=302;res.setHeader('Location',path);res.end()};
  res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');
  const path=new URL(req.url,'https://local.invalid').pathname;
  if(req.method==='GET'&&path==='/entrar')return send(200,login,'text/html');
  const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('distribution_session='))?.slice(21);
  const cookie=(v,age)=>res.setHeader('Set-Cookie',`distribution_session=${v}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${age}`);
  const backend=async(route,options={},access=token)=>{
   const response=await request(config.SUPABASE_URL+route,{...options,headers:{apikey:config.SUPABASE_PUBLISHABLE_KEY,...(access?{Authorization:'Bearer '+access}:{}),'Content-Type':'application/json',...options.headers}});
   const text=await response.text();let data;try{data=text?JSON.parse(text):null}catch{throw Error('Banco temporariamente indisponível.')}
   if(!response.ok){const error=Error(response.status===401?'Sessão expirada. Entre novamente.':'Não foi possível concluir a operação no banco.');error.status=response.status;throw error}return data;
  };
  try{
   if(req.method==='POST'||req.method==='PATCH'){
    const origin=req.headers.origin;const host=req.headers['x-forwarded-host']||req.headers.host;
    if(!origin||new URL(origin).host!==host)return send(403,{error:'Origem não autorizada.'});
    if(Number(req.headers['content-length']||0)>20000)return send(413,{error:'Envio muito grande.'});
   }
   let body;
   if(['POST','PATCH'].includes(req.method)){
    if(req.body!==undefined){body=typeof req.body==='string'?JSON.parse(req.body):req.body;if(JSON.stringify(body).length>20000)return send(413,{error:'Envio muito grande.'})}
    else {let raw='';for await(const part of req){raw+=part;if(raw.length>20000)return send(413,{error:'Envio muito grande.'})}body=JSON.parse(raw)}
   }
   if(path==='/api/login'&&req.method==='POST'){
    let session;try{session=await backend('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email:String(body.email||''),password:String(body.password||'')})},null)}catch{return send(401,{error:'E-mail ou senha inválidos, ou serviço indisponível.'})}
    const admins=await backend('/rest/v1/distribution_admins?select=user_id&limit=1',{},session.access_token);
    if(!admins?.length)return send(403,{error:'Usuário sem autorização para acessar a equipe.'});
    cookie(session.access_token,Math.min(session.expires_in||3600,3600));return send(200,{ok:true});
   }
   if(path==='/cadastro'&&req.method==='GET')return send(200,await readUI(),'text/html');
   if(path==='/api/inscricao'&&req.method==='POST'){
    let clean;try{if(body.website||body.consent!==true)throw Error('Confirme a autorização para o cadastro.');clean=validate(body)}catch(e){return send(400,{error:e.message})}
    const id=randomUUID(),now=new Date().toISOString();
    const data={...clean,status:'PENDENTE',frete:'',contratante:'',protocolo:'NÃO',...Object.fromEntries(stages.map(k=>[k,'PENDENTE'])),created_at:now,origem:'Formulário'};
    await backend('/rest/v1/distribution_drivers',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({id,data,created_at:now})},null);
    return send(201,{protocolo:id,message:'Inscrição recebida!'});
   }
   if(!token)return path.startsWith('/api/')?send(401,{error:'Entre com seu e-mail e senha para continuar.'}):redirect('/entrar');
   let user;try{user=await backend('/auth/v1/user')}catch{return path.startsWith('/api/')?send(401,{error:'Sessão expirada. Entre novamente.'}):redirect('/entrar')}
   if(!user?.id)return send(403,{error:'Acesso não autorizado.'});
   const admins=await backend('/rest/v1/distribution_admins?select=user_id&limit=1');
   if(!admins?.length)return send(403,{error:'Acesso restrito à equipe autorizada.'});
   if(path==='/sair'&&req.method==='GET'){cookie('',0);return redirect('/entrar')}
   if(path==='/'&&req.method==='GET')return send(200,await readUI(),'text/html');
   if(path==='/api/motoristas'&&req.method==='GET'){
    let rows=[],offset=0;
    while(true){const chunk=await backend(`/rest/v1/distribution_drivers?select=id,data,created_at&order=created_at.desc&offset=${offset}&limit=1000`);rows.push(...chunk);if(chunk.length<1000)break;offset+=1000}
    return send(200,rows.map(r=>({...r.data,id:r.id,created_at:r.created_at})));
   }
   if(path.startsWith('/api/motoristas/')&&req.method==='PATCH'){
    const id=path.split('/').pop();if(!/^[\da-f-]{36}$/i.test(id))return send(400,{error:'Cadastro inválido.'});
    const rows=await backend(`/rest/v1/distribution_drivers?select=data&id=eq.${id}`);if(!rows.length)return send(404,{error:'Cadastro não encontrado.'});
    const data=rows[0].data;
    try{Object.assign(data,profilePatch(data,body));}catch(e){return send(400,{error:e.message})}
    for(const k of [...stages,'status'])if(k in body){if(!statuses.includes(body[k]))return send(400,{error:'Status inválido.'});data[k]=body[k]}
    for(const k of ['frete','contratante','observacoes'])if(k in body)data[k]=String(body[k]).slice(0,2000);
    if('protocolo' in body)data.protocolo=body.protocolo==='SIM'?'SIM':'NÃO';data.updated_at=new Date().toISOString();
    await backend(`/rest/v1/distribution_drivers?id=eq.${id}`,{method:'PATCH',body:JSON.stringify({data})});return send(200,{ok:true});
   }
   return send(404,{error:'Página não encontrada.'});
  }catch(e){return send(e instanceof SyntaxError?400:503,{error:e instanceof SyntaxError?'Dados de envio inválidos.':'Serviço temporariamente indisponível. Tente novamente.'})}
 };
}
export default createHandler();
