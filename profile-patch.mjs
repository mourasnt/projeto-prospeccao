const fields=['nome','email','telefone','cpf','rg','placa','ano','tipologia','base','modalidade','cliente'];
function validProfileCPF(c){if(!/^\d{11}$/.test(c)||/^(\d)\1+$/.test(c))return false;for(let n=9;n<11;n++){let sum=0;for(let i=0;i<n;i++)sum+=+c[i]*(n+1-i);if((sum*10%11)%10!==+c[n])return false}return true}
export function profilePatch(current,input){
 const patch={};
 for(const key of fields){
  if(!(key in input)||String(input[key]??'')===String(current[key]??''))continue;
  let value=String(input[key]??'').trim();
  if(value.length>150)throw Error('O campo '+key+' deve ter até 150 caracteres.');
  if(key==='modalidade'){value=normalizedModality(value);if(!value)throw Error('Selecione uma modalidade da lista.');}
  if(key==='base'){value=normalizedOption(value,REGISTRATION_BASES);if(!value)throw Error('Selecione uma cidade/base da lista.');}
  if(key==='cliente'){value=normalizedOption(value,REGISTRATION_CLIENTS);if(!value)throw Error('Selecione um cliente da lista.');}
  if(key==='nome'&&value.length<5)throw Error('Informe o nome completo.');
  if(key==='email'&&value&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))throw Error('Informe um e-mail válido.');
  if(key==='telefone'){value=value.replace(/\D/g,'');if(value&&!/^\d{10,11}$/.test(value))throw Error('Telefone deve conter DDD.');}
  if(key==='cpf'){value=value.replace(/\D/g,'');if(value&&!validProfileCPF(value))throw Error('CPF inválido.');}
  if(key==='placa'){value=value.toUpperCase().replace(/[^A-Z0-9]/g,'');if(!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(value))throw Error('Placa inválida.');}
  if(key==='ano'&&(!/^\d{4}$/.test(value)||+value<1980||+value>new Date().getUTCFullYear()+1))throw Error('Ano do veículo inválido.');
  if(['base','tipologia','modalidade'].includes(key)&&!value)throw Error('Preencha base, veículo e modalidade.');
  patch[key]=value;
 }
 return patch;
}

