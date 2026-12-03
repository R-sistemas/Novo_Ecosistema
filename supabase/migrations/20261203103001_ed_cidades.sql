-- ED-M01: identidade das cidades e dos hosts.
begin;

create schema ed_privado;
revoke all on schema ed_privado from public, anon, authenticated, service_role;
-- Fica inerte até a tabela e a implementação de ED-M09 existirem.
create function ed_privado.flag_ativa(p_empresa uuid,p_flag text)
returns boolean language sql stable set search_path = '' as $$ select false $$;
revoke all on function ed_privado.flag_ativa(uuid,text) from public,anon,authenticated,service_role;

create table ed_privado.cidades (
  id uuid primary key default gen_random_uuid(),
  municipio_ibge integer not null unique,
  uf text not null,
  nome_exibicao text not null check (char_length(btrim(nome_exibicao)) between 1 and 100),
  estado text not null default 'rascunho' check (estado in ('rascunho','habilitada','arquivada')),
  revisao bigint not null default 1 check (revisao > 0),
  criado_em timestamptz not null default statement_timestamp(),
  atualizado_em timestamptz not null default statement_timestamp(),
  check (municipio_ibge between 1000000 and 9999999 and uf = case municipio_ibge / 100000
    when 11 then 'RO' when 12 then 'AC' when 13 then 'AM' when 14 then 'RR'
    when 15 then 'PA' when 16 then 'AP' when 17 then 'TO' when 21 then 'MA'
    when 22 then 'PI' when 23 then 'CE' when 24 then 'RN' when 25 then 'PB'
    when 26 then 'PE' when 27 then 'AL' when 28 then 'SE' when 29 then 'BA'
    when 31 then 'MG' when 32 then 'ES' when 33 then 'RJ' when 35 then 'SP'
    when 41 then 'PR' when 42 then 'SC' when 43 then 'RS' when 50 then 'MS'
    when 51 then 'MT' when 52 then 'GO' when 53 then 'DF' else '' end and uf <> '')
);

create table ed_privado.aliases_cidade (
  alias varchar(63) collate "C" primary key,
  cidade_id uuid references ed_privado.cidades(id),
  estado text not null check (estado in ('canonico','legado','reservado')),
  criado_em timestamptz not null default statement_timestamp(),
  check (estado = 'reservado' or cidade_id is not null),
  check (alias ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$' and alias !~ '^[0-9]+$' and alias !~ '^xn--'),
  check (alias not in ('www','api','admin','central','static','assets','preview','homologacao')
    or (estado = 'reservado' and cidade_id is null))
);
create unique index ed_alias_canonico on ed_privado.aliases_cidade(cidade_id) where estado = 'canonico';
insert into ed_privado.aliases_cidade(alias, estado)
  select nome, 'reservado' from unnest(array['www','api','admin','central','static','assets','preview','homologacao']) nome;

create function ed_privado.preservar_alias()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception using errcode = '23514', message = 'Alias deve permanecer reservado';
  end if;
  if (new.alias, new.cidade_id) is distinct from (old.alias, old.cidade_id) then
    raise exception using errcode = '23514', message = 'Identidade do alias é imutável';
  end if;
  return new;
end
$$;
create trigger preservar_alias before update or delete on ed_privado.aliases_cidade
  for each row execute function ed_privado.preservar_alias();

alter table ed_privado.cidades enable row level security;
alter table ed_privado.aliases_cidade enable row level security;
revoke all on all tables in schema ed_privado from public, anon, authenticated, service_role;
commit;
