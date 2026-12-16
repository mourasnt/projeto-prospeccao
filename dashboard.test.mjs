import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
for(const path of ['worker/ui.html','independente/ui.html']){
 test(path+': dashboard inicial, navegação e lista restrita a concluídos',async()=>{
  const html=await readFile(new URL(path,import.meta.url),'utf8');
  const nodes=new Map([...html.matchAll(/id="([^"]+)"/g)].map(([,id])=>[id,{value:'',textContent:'',innerHTML:'',disabled:false,attrs:{},classList:{values:new Set(),add(s){this.values.add(s)},remove(s){this.values.delete(s)},toggle(s,on){if(on)this.add(s);else this.remove(s)}},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]}}]));
  const context=vm.createContext({document:{querySelector:()=>({files:[]}),getElementById:id=>{assert.ok(nodes.has(id),'elemento existe: '+id);return nodes.get(id)}},location:{pathname:'/cadastro'},window:{},setTimeout:()=>{},FormData:class{}});
  vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1],context);
  vm.runInContext(`records=[{id:'1',nome:'Pendente Teste',status:'PENDENTE',base:'A'},{id:'2',nome:'Concluído Teste',status:'CONCLUIDO',base:'B',login:'CONCLUIDO'},{id:'3',nome:'Reprovado Teste',status:'REPROVADO',base:'A'}];showView('home');renderOverview()`,context);
  assert.equal(nodes.get('page-title').textContent,'Dashboard da operação');
  assert.equal(nodes.get('drivers-view').classList.values.has('hidden'),true);
  assert.match(nodes.get('status-chart').innerHTML,/Concluídos: 33,3%/);assert.match(nodes.get('status-chart').innerHTML,/Não concluídos: 66,7%/);
  vm.runInContext("showView('completed');",context);
  assert.equal(nodes.get('status').disabled,true);
  assert.match(nodes.get('rows').innerHTML,/Concluído Teste/);
  assert.doesNotMatch(nodes.get('rows').innerHTML,/Pendente Teste|Reprovado Teste/);
  // Mesmo alterando o filtro pelo DOM, a lista mantém seu escopo.
  vm.runInContext("$('status').value='';render()",context);
  assert.equal(nodes.get('count').textContent,'(1)');
  vm.runInContext("records[1].status='PENDENTE';render();",context);
  assert.equal(nodes.get('count').textContent,'(0)');
  vm.runInContext("showView('all')",context);
  assert.equal(nodes.get('status').disabled,false);
  assert.equal(nodes.get('count').textContent,'(3)');
  assert.equal(nodes.get('allnav').attrs['aria-current'],'page');
  assert.ok(!html.includes('pendingnav'));
  vm.runInContext(`records=[{base:' São Paulo ',modalidade:'FIRST MILE',status:'PENDENTE'},{base:'SAO PAULO',modalidade:'first mile',status:'EM ANÁLISE'},{base:'Campinas',modalidade:'LAST MILE',status:'CONCLUIDO'},{base:'<Cidade>',modalidade:'FIRST MILE',status:'REPROVADO'},{base:'',modalidade:'FIRST MILE',status:'PENDENTE'}];cityModality='FIRST MILE';renderCityDashboard()`,context);
  if(path!=='worker/ui.html'){assert.equal(nodes.get('city-total').textContent,'4');assert.equal(nodes.get('city-pending').textContent,'3');}
  assert.match(nodes.get('city-chart').innerHTML,/SAO PAULO/);
  assert.equal((nodes.get('city-chart').innerHTML.match(/<span>SAO PAULO<\/span>/g)||[]).length,1);
  assert.match(nodes.get('city-chart').innerHTML,/SEM CIDADE INFORMADA/);
  assert.doesNotMatch(nodes.get('city-chart').innerHTML,/CAMPINAS/);
  vm.runInContext("cityModality='';$('city-status').value='completed';renderCityDashboard()",context);
  assert.match(nodes.get('city-chart').innerHTML,/CAMPINAS/);
  assert.doesNotMatch(nodes.get('city-chart').innerHTML,/SAO PAULO/);
  vm.runInContext(path==='worker/ui.html'?"cityModality='';$('city-status').value='rejected';renderCityDashboard()":"$('city-status').value='all';renderCityDashboard()",context);
  assert.match(nodes.get('city-chart').innerHTML,/&lt;CIDADE&gt;/);
  vm.runInContext("records=[];renderCityDashboard()",context);
  assert.match(nodes.get('city-chart').innerHTML,/Nenhum motorista/);
  if(path!=='worker/ui.html')assert.equal(nodes.get('city-pending').textContent,'0');
  assert.ok(!html.includes('id="stage-chart"'));
  assert.ok(!html.includes('Progresso geral das etapas'));
  if(path==='worker/ui.html'){
   vm.runInContext("records=[{base:'GUARULHOS',modalidade:'FIRST MILE',status:'PENDENTE'},{base:'OSASCO',modalidade:'FIRST MILE',status:'DESISTIU'},{base:'CAMPINAS',modalidade:'FIRST MILE',status:'REPROVADO'},{base:'CURITIBA',modalidade:'FIRST MILE',status:'CONCLUIDO'}];cityModality='FIRST MILE'",context);
   for(const [mode,city] of [['pending','GUARULHOS'],['withdrawn','OSASCO'],['rejected','CAMPINAS'],['completed','CURITIBA']]){nodes.get('city-status').value=mode;vm.runInContext('renderCityDashboard()',context);assert.match(nodes.get('city-chart').innerHTML,new RegExp(city));for(const other of ['GUARULHOS','OSASCO','CAMPINAS','CURITIBA'].filter(name=>name!==city))assert.doesNotMatch(nodes.get('city-chart').innerHTML,new RegExp(other))}
  }

  if(path==='worker/ui.html'){
   vm.runInContext("records=[{id:'a',nome:'Amazon Um',base:'GUARULHOS',cliente:'AMAZON',status:'PENDENTE'},{id:'b',nome:'Shopee Um',base:'GUARULHOS',cliente:'SHOPEE',status:'PENDENTE'},{id:'c',nome:'Amazon Dois',base:'OSASCO',cliente:'AMAZON',status:'CONCLUIDO'},{id:'d',nome:'Sem cliente',base:'OSASCO',status:'PENDENTE'}];showView('all');$('client-filter').value='AMAZON';render()",context);
   assert.equal(nodes.get('count').textContent,'(2)');assert.match(nodes.get('rows').innerHTML,/Amazon Um/);assert.match(nodes.get('rows').innerHTML,/Amazon Dois/);assert.doesNotMatch(nodes.get('rows').innerHTML,/Shopee Um/);
   vm.runInContext("$('client-filter').value='__no_client__';render()",context);assert.equal(nodes.get('count').textContent,'(1)');assert.match(nodes.get('rows').innerHTML,/Sem cliente/);
   vm.runInContext("showView('completed');$('client-filter').value='AMAZON';render()",context);assert.equal(nodes.get('count').textContent,'(1)');
   vm.runInContext("records=[{id:'a',nome:'Amazon First',cliente:'AMAZON',modalidade:'FIRST MILE',status:'CONCLUIDO'},{id:'b',nome:'Amazon Last',cliente:'AMAZON',modalidade:'LAST MILE',status:'CONCLUIDO'},{id:'c',nome:'Shopee First',cliente:'SHOPEE',modalidade:'FIRST MILE',status:'CONCLUIDO'},{id:'d',nome:'Amazon First Pendente',cliente:'AMAZON',modalidade:'FIRST MILE',status:'PENDENTE'}];showView('all');$('client-filter').value='AMAZON';$('modality-filter').value='FIRST MILE';render()",context);
   assert.equal(nodes.get('count').textContent,'(2)');assert.match(nodes.get('rows').innerHTML,/Amazon First/);assert.doesNotMatch(nodes.get('rows').innerHTML,/Amazon Last|Shopee First/);
   vm.runInContext("showView('completed');$('client-filter').value='AMAZON';$('modality-filter').value='FIRST MILE';render()",context);assert.equal(nodes.get('count').textContent,'(1)');
   vm.runInContext("$('modality-filter').value='MIDLE HUB';render()",context);assert.equal(nodes.get('count').textContent,'(0)');
   for(const missing of ['login','app','treinamento']){const pending=vm.runInContext("hasPendingStages({status:'PENDENTE',login:'CONCLUIDO',app:'CONCLUIDO',treinamento:'CONCLUIDO',"+missing+":'PENDENTE'},['login','app','treinamento'])",context);assert.equal(pending,true)}
   vm.runInContext("records=[{status:'PENDENTE',login:'PENDENTE',app:'PENDENTE',treinamento:'PENDENTE',seguro:'CONCLUIDO',toxicologico:'CONCLUIDO'},{status:'EM ANÁLISE',login:'CONCLUIDO',app:'CONCLUIDO',treinamento:'CONCLUIDO',seguro:'PENDENTE',toxicologico:'CONCLUIDO'},{status:'PENDENTE',login:'PENDENTE',app:'PENDENTE',treinamento:'PENDENTE',seguro:'PENDENTE',toxicologico:'PENDENTE'},{status:'CONCLUIDO'},{status:'REPROVADO'}];renderOverview()",context);
   assert.equal(vm.runInContext("dashboardGroupCount('PENDENTE DE APP')",context),2);
   assert.equal(vm.runInContext("dashboardGroupCount('AGUARDANDO SEGURO')",context),1);
   assert.equal(vm.runInContext("dashboardGroupCount('CONCLUIDO')",context),1);
   assert.equal(vm.runInContext("dashboardGroupCount('REPROVADO')",context),1);
   assert.match(nodes.get('status-chart').innerHTML,/AGUARDANDO SEGURO<\/span><b>1<\/b>/);
   assert.doesNotMatch(nodes.get('status-chart').innerHTML,/Login 3ZX, Aplicativo ou Treinamento|EM ANÁLISE/);
   vm.runInContext("records.push({status:'DESISTIU'},{status:'PENDENTE',login:'CONCLUIDO',app:'CONCLUIDO',treinamento:'CONCLUIDO',seguro:'CONCLUIDO',toxicologico:'CONCLUIDO'})",context);
   assert.equal(vm.runInContext("['PENDENTE DE APP','AGUARDANDO SEGURO','CONCLUIDO','REPROVADO','DESISTIU'].reduce((sum,group)=>sum+dashboardGroupCount(group),0)===records.length",context),true);
   assert.equal(vm.runInContext("records.every(d=>['PENDENTE DE APP','AGUARDANDO SEGURO','CONCLUIDO','REPROVADO','DESISTIU'].filter(group=>matchesDashboardGroup(d,group)).length===1)",context),true);
   for(const missing of ['seguro','toxicologico'])assert.equal(vm.runInContext("hasPendingStages({status:'PENDENTE',login:'PENDENTE',app:'PENDENTE',treinamento:'PENDENTE',seguro:'CONCLUIDO',toxicologico:'CONCLUIDO',"+missing+":'PENDENTE'},['seguro','toxicologico'])",context),true);
  }
 });
}
