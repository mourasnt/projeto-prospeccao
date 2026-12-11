-- Tabelas específicas da Central; não altera tabelas de outros sistemas.
begin;
create table public.distribution_admins (
 user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.distribution_admins enable row level security;
grant select on public.distribution_admins to authenticated;
create policy own_admin_membership on public.distribution_admins for select to authenticated using (user_id=(select auth.uid()));
insert into public.distribution_admins(user_id)
 select id from auth.users where lower(email)='gabrielcesar062814@gmail.com' and email_confirmed_at is not null;
create table public.distribution_drivers (
 id uuid primary key default gen_random_uuid(),
 data jsonb not null,
 created_at timestamptz not null default now(),
 constraint required_registration check (
  jsonb_typeof(data)='object'
  and coalesce(length(data->>'nome'),0) between 5 and 150
  and coalesce(data->>'email','') ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  and coalesce(data->>'telefone','') ~ '^[0-9]{10,11}$'
  and coalesce(data->>'placa','') ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'
  and coalesce(data->>'ano','') ~ '^[0-9]{4}$'
  and coalesce(length(data->>'base'),0) between 1 and 150
  and coalesce(length(data->>'tipologia'),0) between 1 and 150
  and coalesce(length(data->>'modalidade'),0) between 1 and 150
  and octet_length(data::text)<20000
 )
);
alter table public.distribution_drivers enable row level security;
grant insert on public.distribution_drivers to anon,authenticated;
grant select,update on public.distribution_drivers to authenticated;
-- Inscrições públicas só podem começar pendentes e sem campos administrativos.
create policy public_registration on public.distribution_drivers for insert to anon,authenticated with check (
 data->>'status'='PENDENTE' and data->>'origem'='Formulário'
 and data->>'login'='PENDENTE' and data->>'app'='PENDENTE'
 and data->>'seguro'='PENDENTE' and data->>'toxicologico'='PENDENTE'
 and data->>'treinamento'='PENDENTE' and data->>'protocolo'='NÃO'
 and data->>'frete'='' and data->>'contratante'=''
 and not (data ? 'observacoes')
);
create policy admin_read on public.distribution_drivers for select to authenticated using (
 exists(select 1 from public.distribution_admins where user_id=(select auth.uid()))
);
create policy admin_update on public.distribution_drivers for update to authenticated using (
 exists(select 1 from public.distribution_admins where user_id=(select auth.uid()))
) with check (
 exists(select 1 from public.distribution_admins where user_id=(select auth.uid()))
);
create index distribution_drivers_created on public.distribution_drivers(created_at desc);
commit;
