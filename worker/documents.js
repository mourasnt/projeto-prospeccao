const DOCUMENT_CATEGORIES={cnh:'CNH',crlv:'CRLV',antt:'ANTT',residencia:'Comprovante de residência'};
const DOCUMENT_MAX_FILE=10*1024*1024,DOCUMENT_MAX_TOTAL=40*1024*1024,DOCUMENT_MAX_REQUEST=DOCUMENT_MAX_TOTAL+256*1024;
function boundedDocumentStream(request,max){
 if(Number(request.headers.get('content-length')||0)>max)throw documentError('O envio excede o limite de tamanho.',413);
 let total=0;
 return request.body?.pipeThrough(new TransformStream({transform(chunk,controller){total+=chunk.byteLength;if(total>max)throw documentError('O envio excede o limite de tamanho.',413);controller.enqueue(chunk)}}));
}
function documentError(message,status=400){const error=Error(message);error.status=status;return error}
async function limitedBody(request,max){
 if(Number(request.headers.get('content-length')||0)>max)throw documentError('O envio excede o limite de tamanho.',413);
 const reader=request.body?.getReader();if(!reader)return new Uint8Array();
 let size=0;const chunks=[];
 try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw documentError('O envio excede o limite de tamanho.',413)}chunks.push(value)}}finally{reader.releaseLock()}
 const result=new Uint8Array(size);let offset=0;for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length}return result;
}
function detectedDocumentType(bytes){if(bytes.length>=5&&String.fromCharCode(...bytes.slice(0,5))==='%PDF-')return'application/pdf';if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((byte,i)=>bytes[i]===byte))return'image/png';if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return'image/jpeg';return null}
export async function parseRegistration(request){
 const type=request.headers.get('content-type')||'';
 if(!type.toLowerCase().startsWith('multipart/form-data')){
  try{return{input:JSON.parse(new TextDecoder().decode(await limitedBody(request,20000))),files:[]}}catch(error){if(error.status)throw error;throw documentError('Dados de inscrição inválidos.')}
 }
 let form;
 try{form=await new Response(boundedDocumentStream(request,DOCUMENT_MAX_REQUEST),{headers:{'Content-Type':type}}).formData()}catch(error){if(error.status)throw error;throw documentError('Não foi possível ler os anexos. Selecione os arquivos novamente.')}
 const input={},files=[],counts={};let total=0,textSize=0;
 for(const [key,value] of form){
  if(typeof value==='string'){textSize+=value.length;if(textSize>20000)throw documentError('Os dados de texto excedem o limite.',413);input[key]=value;continue}
  if(!value.name&&value.size===0)continue;
  const category=key.startsWith('document_')?key.slice(9):'';
  if(!Object.hasOwn(DOCUMENT_CATEGORIES,category))throw documentError('Categoria de documento inválida.');
  counts[category]=(counts[category]||0)+1;if(counts[category]>3)throw documentError('Envie até 3 arquivos por categoria.');
  if(!value.size)throw documentError('Não é possível enviar um arquivo vazio.');
  if(value.size>DOCUMENT_MAX_FILE)throw documentError('Cada arquivo deve ter até 10 MB.',413);
  total+=value.size;if(total>DOCUMENT_MAX_TOTAL)throw documentError('A soma dos anexos deve ter até 40 MB.',413);
  const data=new Uint8Array(await value.arrayBuffer()),contentType=detectedDocumentType(data);
  if(!contentType||value.type&&value.type!==contentType&&value.type!=='application/octet-stream')throw documentError('Envie apenas arquivos PDF, JPG ou PNG válidos.');
  const name=value.name.replace(/[\u0000-\u001f\u007f/\\]/g,'_').slice(0,150)||'documento';
  const ext=contentType==='application/pdf'?/\.pdf$/i:contentType==='image/png'?/\.png$/i:/\.jpe?g$/i;
  if(!ext.test(name))throw documentError('A extensão do arquivo não corresponde ao conteúdo. Use PDF, JPG ou PNG.');
  files.push({category,name,contentType,data,size:data.length});
 }
 input.consent=input.consent==='true';return {input,files};
}
export async function saveRegistration(env,id,record,files){
 if(files.length&&!env.BUCKET)throw documentError('O armazenamento de documentos está indisponível. Tente novamente mais tarde.',503);
 const now=record.created_at,uploaded=[],documents=[];
 try{
  for(const file of files){const documentId=crypto.randomUUID(),key='registrations/'+id+'/'+documentId;uploaded.push(key);await env.BUCKET.put(key,file.data,{httpMetadata:{contentType:file.contentType}});documents.push({id:documentId,key,...file})}
  await env.DB.batch([
   env.DB.prepare('INSERT INTO registrations (id,data,created_at) VALUES (?,?,?)').bind(id,JSON.stringify(record),now),
   ...documents.map(file=>env.DB.prepare('INSERT INTO registration_documents (id,registration_id,category,name,content_type,size,storage_key,created_at) VALUES (?,?,?,?,?,?,?,?)').bind(file.id,id,file.category,file.name,file.contentType,file.size,file.key,now))
  ]);
 }catch(error){if(uploaded.length)try{await env.BUCKET.delete(uploaded)}catch{console.error('Falha ao limpar anexos de envio interrompido.')}throw error}
}
export async function documentRoute(request,env,user){
 const path=new URL(request.url).pathname;
 const listing=path.match(/^\/api\/motoristas\/([^/]+)\/documentos$/),download=path.match(/^\/api\/documentos\/([^/]+)$/);
 if(!listing&&!download)return null;
 if(!user)return json({error:'Acesso restrito à equipe autorizada.'},403);
 if(request.method!=='GET')return json({error:'Método não permitido.'},405);
 if(listing){if(!await env.DB.prepare('SELECT id FROM registrations WHERE id=?').bind(listing[1]).first())return json({error:'Cadastro não encontrado.'},404);const {results}=await env.DB.prepare('SELECT id,category,name,content_type,size,created_at FROM registration_documents WHERE registration_id=? ORDER BY created_at,id').bind(listing[1]).all();return json(results.map(file=>({...file,label:DOCUMENT_CATEGORIES[file.category],url:'/api/documentos/'+file.id})))}
 const file=await env.DB.prepare('SELECT storage_key,name,content_type,size FROM registration_documents WHERE id=?').bind(download[1]).first();if(!file)return json({error:'Documento não encontrado.'},404);
 if(!env.BUCKET)return json({error:'Armazenamento temporariamente indisponível.'},503);
 const object=await env.BUCKET.get(file.storage_key);if(!object)return json({error:'Arquivo indisponível.'},404);
 return new Response(object.body,{headers:{'Content-Type':file.content_type,'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.name).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase()),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'",'Referrer-Policy':'no-referrer'}});
}
