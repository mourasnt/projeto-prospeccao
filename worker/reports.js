function reportKey(value){return String(value??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleUpperCase('pt-BR')}
function csvCell(value){let text=String(value??'').replaceAll('\u0000','');if(/^[\s\u0000-\u001f]*[=+@-]/.test(text)||/^[\t\r\n]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"'}
async function activeDriversReport(request,env){
 const params=new URL(request.url).searchParams,client=params.get('cliente')||'',modality=params.get('modalidade')||'',query=(params.get('busca')||'').trim().toLocaleLowerCase('pt-BR');
 if(client.length>150||modality.length>150||query.length>300)return json({error:'Filtro de relatório inválido.'},400);
 const {results}=await env.DB.prepare('SELECT id,data,created_at FROM registrations ORDER BY created_at DESC,id').all();
 const rows=results.map(row=>{const data=JSON.parse(row.data);return {...data,id:row.id,created_at:row.created_at,modalidade:normalizedModality(data.modalidade)||data.modalidade}}).filter(data=>data.status==='CONCLUIDO'&&(!client||(client==='__no_client__'?!data.cliente:reportKey(data.cliente)===reportKey(client)))&&(!modality||(modality==='__no_modality__'?!data.modalidade:reportKey(data.modalidade)===reportKey(modality)))&&(!query||[data.nome,data.placa,data.cpf,data.telefone,data.email].some(value=>String(value||'').toLocaleLowerCase('pt-BR').includes(query))));
 if(!rows.length)return json({error:'Nenhum motorista ativo encontrado com os filtros selecionados.'},404);
 const columns=[['nome','Nome'],['email','E-mail'],['telefone','Telefone'],['cpf','CPF'],['rg','RG'],['base','Cidade / Base'],['cliente','Cliente'],['modalidade','Modalidade'],['tipologia','Tipo de veículo'],['placa','Placa'],['ano','Ano do veículo']];
 const csv='\ufeff'+[columns.map(([,label])=>label),...rows.map(row=>columns.map(([key])=>row[key]??''))].map(line=>line.map(csvCell).join(';')).join('\r\n');
 return new Response(csv,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="motoristas-ativos-'+new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date())+'.csv"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Report-Count':String(rows.length)}});
}
