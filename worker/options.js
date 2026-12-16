const REGISTRATION_BASES=['GUARULHOS','OSASCO','HORTOLÂNDIA','SUMARÉ','ABC','CAMPINAS','JUNDIAÍ','VILA EMA','VILA SOCORRO','LONDRINA','CURITIBA','CONTAGEM','COTIA','CANOAS','BRASÍLIA','LAPA'];
const REGISTRATION_CLIENTS=['AMAZON','SHOPEE','PREMIER','VEDACIT','MAGALU'];
function normalizedOption(value,options){const key=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toLocaleUpperCase('pt-BR');return options.find(option=>key(option)===key(value))||null}

const REGISTRATION_MODALITIES=['FIRST MILE','LAST MILE','MIDLE HUB','OUTRA'];
function normalizedModality(value){const text=String(value??'').trim().toLocaleUpperCase('pt-BR');return normalizedOption(text==='LINE HAUL'?'MIDLE HUB':text,REGISTRATION_MODALITIES)}
