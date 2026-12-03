-- ED-M02: vínculo e namespace de rotas atuais e históricas.
begin;

create domain ed_privado.segmento_rota as varchar(63) collate "C" check (
  value ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$'
  and value not in ('api','admin','central','assets','static','ed','preview','homologacao',
    'cardapio','retirada','kds','monitor','equipe','login','manifest','robots','sitemap')
);

create table ed_privado.estabelecimentos (
  empresa_id uuid primary key references public.empresas(id),
  cidade_id uuid not null references ed_privado.cidades(id),
  setor_slug ed_privado.segmento_rota,
  setor_normalizado text collate "C" generated always as (coalesce(setor_slug::text, '')) stored,
  slug_publico ed_privado.segmento_rota not null,
  revisao_vinculo bigint not null default 1 check (revisao_vinculo > 0),
  criado_em timestamptz not null default statement_timestamp(),
  atualizado_em timestamptz not null default statement_timestamp(),
  unique(cidade_id, setor_normalizado, slug_publico)
);

create table ed_privado.rotas_legadas (
  cidade_id uuid not null references ed_privado.cidades(id),
  setor_slug ed_privado.segmento_rota,
  setor_normalizado text collate "C" generated always as (coalesce(setor_slug::text, '')) stored,
  slug_publico ed_privado.segmento_rota not null,
  empresa_id uuid not null references public.empresas(id),
  estado text not null default 'reservada' check (estado in ('reservada','redirecionavel')),
  criado_em timestamptz not null default statement_timestamp(),
  primary key(cidade_id, setor_normalizado, slug_publico)
);

-- Atualiza a mesma linha para serializar a disputa entre as duas tabelas, inclusive em REPEATABLE READ.
create function ed_privado.proteger_namespace()
returns trigger language plpgsql set search_path = '' as $$
declare
  cidades uuid[];
  cidade uuid;
begin
  if tg_op = 'DELETE' and tg_table_name = 'rotas_legadas' then
    raise exception using errcode = '23514', message = 'Rota histórica deve permanecer reservada';
  end if;
  if tg_op = 'UPDATE' and new.empresa_id is distinct from old.empresa_id then
    raise exception using errcode = '23514', message = 'Empresa da rota é imutável';
  end if;
  if tg_op = 'UPDATE' and tg_table_name = 'rotas_legadas'
    and (new.cidade_id, new.setor_slug, new.slug_publico)
       is distinct from (old.cidade_id, old.setor_slug, old.slug_publico) then
    raise exception using errcode = '23514', message = 'Identidade da rota histórica é imutável';
  end if;
  cidades := case tg_op when 'INSERT' then array[new.cidade_id]
    when 'DELETE' then array[old.cidade_id] else array[old.cidade_id,new.cidade_id] end;
  for cidade in select distinct x from unnest(cidades) x order by x loop
    update ed_privado.cidades set revisao = revisao + 1 where id = cidade;
  end loop;
  if tg_op = 'DELETE' then return old; end if;
  if tg_table_name = 'estabelecimentos' then
    if exists (select 1 from ed_privado.rotas_legadas r where r.cidade_id = new.cidade_id
      and r.setor_normalizado = coalesce(new.setor_slug::text,'') and r.slug_publico = new.slug_publico) then
      raise exception using errcode = '23505', message = 'Rota reservada';
    end if;
    if tg_op = 'UPDATE' then
      new.revisao_vinculo := old.revisao_vinculo + 1;
      new.atualizado_em := clock_timestamp();
    end if;
  elsif exists (select 1 from ed_privado.estabelecimentos e where e.cidade_id = new.cidade_id
      and e.setor_normalizado = coalesce(new.setor_slug::text,'') and e.slug_publico = new.slug_publico) then
    raise exception using errcode = '23505', message = 'Rota já atribuída';
  end if;
  return new;
end
$$;

create function ed_privado.reservar_rota_anterior()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or (new.cidade_id, new.setor_slug, new.slug_publico)
    is distinct from (old.cidade_id, old.setor_slug, old.slug_publico) then
    insert into ed_privado.rotas_legadas(cidade_id,setor_slug,slug_publico,empresa_id,estado)
      values(old.cidade_id,old.setor_slug,old.slug_publico,old.empresa_id,
        case when tg_op = 'UPDATE' and old.cidade_id = new.cidade_id
          then 'redirecionavel' else 'reservada' end);
  end if;
  return null;
end
$$;

create trigger ed_namespace_vinculo before insert or update or delete on ed_privado.estabelecimentos
  for each row execute function ed_privado.proteger_namespace();
create trigger ed_namespace_legado before insert or update or delete on ed_privado.rotas_legadas
  for each row execute function ed_privado.proteger_namespace();
create trigger ed_reservar_rota after update or delete on ed_privado.estabelecimentos
  for each row execute function ed_privado.reservar_rota_anterior();
alter table ed_privado.estabelecimentos enable row level security;
alter table ed_privado.rotas_legadas enable row level security;
revoke all on ed_privado.estabelecimentos, ed_privado.rotas_legadas from public, anon, authenticated, service_role;
commit;
