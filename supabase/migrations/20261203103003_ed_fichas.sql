-- ED-M03: conteúdo versionado, publicação e acesso à prévia.
begin;

create table ed_privado.midias (
  empresa_id uuid not null references public.empresas(id),
  chave text not null default replace(gen_random_uuid()::text,'-','') check (chave ~ '^[0-9a-f]{32}$'),
  objeto_privado text not null unique check (objeto_privado ~ '^[0-9a-f-]{36}/[0-9a-f]{32}\.(jpg|png|webp)$'),
  mime text not null check (mime in ('image/jpeg','image/png','image/webp')),
  verificada_em timestamptz not null,
  primary key (empresa_id,chave),
  check (split_part(objeto_privado,'/',1) = empresa_id::text),
  check (objeto_privado = empresa_id::text || '/' || chave || case mime
    when 'image/jpeg' then '.jpg' when 'image/png' then '.png' else '.webp' end)
);

create table ed_privado.fichas_revisoes (
  empresa_id uuid not null references public.empresas(id),
  revisao bigint not null check (revisao > 0),
  revisao_vinculo bigint not null check (revisao_vinculo > 0),
  autor_id uuid not null references auth.users(id),
  criado_em timestamptz not null default statement_timestamp(),
  estado text not null default 'rascunho'
    check (estado in ('rascunho','enviada','reprovada','aprovada','substituida')),
  nome text not null check (char_length(btrim(nome)) between 1 and 100),
  segmento text not null check (char_length(btrim(segmento)) between 1 and 80),
  logo_chave text,
  foto_chave text,
  primary key (empresa_id,revisao),
  foreign key (empresa_id,logo_chave) references ed_privado.midias(empresa_id,chave),
  foreign key (empresa_id,foto_chave) references ed_privado.midias(empresa_id,chave)
);

create table ed_privado.publicacoes (
  empresa_id uuid primary key references public.empresas(id),
  revisao_aprovada bigint not null,
  estado text not null check (estado in ('publicada','despublicada')),
  revisao bigint not null check (revisao > 0),
  autor_id uuid not null references auth.users(id),
  atualizado_em timestamptz not null default clock_timestamp(),
  foreign key(empresa_id,revisao_aprovada) references ed_privado.fichas_revisoes(empresa_id,revisao)
);

create table ed_privado.previews (
  digest bytea primary key check (octet_length(digest) = 32),
  empresa_id uuid not null,
  revisao bigint not null,
  emissor uuid not null references auth.users(id),
  criado_em timestamptz not null default clock_timestamp(),
  expira_em timestamptz generated always as
    (timezone('UTC',timezone('UTC',criado_em) + interval '30 minutes')) stored,
  revogado_em timestamptz,
  foreign key(empresa_id,revisao) references ed_privado.fichas_revisoes(empresa_id,revisao)
);
create index ed_preview_revisao on ed_privado.previews(empresa_id,revisao) where revogado_em is null;

create function ed_privado.congelar_revisao()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.estado = 'rascunho' then return new; end if;
  elsif tg_op = 'DELETE' then
    if old.estado = 'rascunho' then return old; end if;
  elsif (new.empresa_id,new.revisao,new.revisao_vinculo,new.autor_id,new.criado_em)
    is not distinct from (old.empresa_id,old.revisao,old.revisao_vinculo,old.autor_id,old.criado_em) then
    if old.estado = 'rascunho' and new.estado in ('rascunho','enviada') then return new; end if;
    if (new.nome,new.segmento,new.foto_chave,new.logo_chave)
      is not distinct from (old.nome,old.segmento,old.foto_chave,old.logo_chave)
      and ((old.estado = 'enviada' and new.estado in ('reprovada','aprovada'))
        or (old.estado = 'aprovada' and new.estado = 'substituida')) then return new; end if;
  end if;
  raise exception using errcode = '23514', message = 'Revisão congelada ou transição inválida';
end
$$;

create function ed_privado.congelar_midia()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = '23514', message = 'Mídia validada é imutável';
end
$$;

create trigger ed_congelar_revisao before insert or update or delete on ed_privado.fichas_revisoes
  for each row execute function ed_privado.congelar_revisao();
create trigger ed_congelar_midia before update on ed_privado.midias
  for each row execute function ed_privado.congelar_midia();

create function ed_privado.aprovar_ficha(
  p_empresa uuid,p_ficha bigint,p_publicacao bigint,p_autor uuid
) returns bigint language plpgsql set search_path = '' as $$
declare
  anterior ed_privado.publicacoes;
  vinculo bigint;
begin
  perform 1 from public.empresas where id = p_empresa for update;
  select revisao_vinculo into vinculo from ed_privado.estabelecimentos
    where empresa_id = p_empresa for share;
  select * into anterior from ed_privado.publicacoes where empresa_id = p_empresa for update;
  if p_publicacao is distinct from coalesce(anterior.revisao,0) or vinculo is null then
    raise exception using errcode = '23505', message = 'Publicação ou vínculo mudou';
  end if;
  update ed_privado.fichas_revisoes set estado = 'aprovada'
    where empresa_id = p_empresa and revisao = p_ficha and estado = 'enviada'
      and revisao_vinculo = vinculo;
  if not found then raise exception using errcode = '23505', message = 'Revisão submetida mudou'; end if;
  update ed_privado.fichas_revisoes set estado = 'substituida'
    where empresa_id = p_empresa and revisao = anterior.revisao_aprovada;
  insert into ed_privado.publicacoes(empresa_id,revisao_aprovada,estado,revisao,autor_id)
  values(p_empresa,p_ficha,'publicada',p_publicacao + 1,p_autor)
  on conflict(empresa_id) do update set revisao_aprovada=excluded.revisao_aprovada,
    estado=excluded.estado,revisao=excluded.revisao,autor_id=excluded.autor_id,atualizado_em=clock_timestamp();
  update ed_privado.previews set revogado_em = clock_timestamp()
    where empresa_id = p_empresa and revogado_em is null;
  return p_publicacao + 1;
end
$$;

alter table ed_privado.midias enable row level security;
alter table ed_privado.fichas_revisoes enable row level security;
alter table ed_privado.publicacoes enable row level security;
alter table ed_privado.previews enable row level security;
revoke all on ed_privado.midias,ed_privado.fichas_revisoes,ed_privado.publicacoes,ed_privado.previews
  from public,anon,authenticated,service_role;
commit;
