export function validate(d){
 const clean={};for(const k of ['nome','email','telefone','cpf','rg','placa','ano','tipologia','base','modalidade'])clean[k]=String(d[k]??'').trim().slice(0,150);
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

