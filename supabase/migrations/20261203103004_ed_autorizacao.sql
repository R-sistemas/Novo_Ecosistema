-- ED-M04: papéis, revisão CA, prévia, retirada e auditoria.
begin;

insert into painel_privado.capacidades_centrais(codigo) values
  ('ed.cidade.gerir'),('ed.vinculo.gerir'),('ed.ficha.revisar'),('ed.ficha.editar'),
  ('ed.publicacao.gerir'),('ed.agenda.editar'),('ed.agenda.intervir'),
  ('ed.auditoria.ler'),('ed.metricas.ler'),('ed.retirada.gerir');
insert into painel_privado.capacidades_por_papel(papel,capacidade)
  select 'central',codigo from painel_privado.capacidades_centrais where codigo like 'ed.%';

create unique index auditoria_ed_requisicao on painel_privado.auditoria(acao,requisicao_id)
  where acao like 'ed.%';

create table ed_privado.retirada (
  empresa_id uuid primary key references public.empresas(id),
  retirada_habilitada boolean not null default false,
  endereco_validado text check (char_length(btrim(endereco_validado)) between 8 and 300),
  validado_em timestamptz,
  validado_por uuid references auth.users(id),
  revisao bigint not null default 1 check (revisao > 0),
  check ((endereco_validado is null and validado_em is null and validado_por is null)
    or (endereco_validado is not null and validado_em is not null and validado_por is not null)),
  check (not retirada_habilitada or endereco_validado is not null)
);
alter table ed_privado.retirada enable row level security;
revoke all on ed_privado.retirada from public,anon,authenticated,service_role;

create function public.ed_ca_configurar_retirada(p_empresa uuid,p_revisao bigint,
  p_habilitar boolean,p_endereco_validado text,p_requisicao uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  autor uuid := painel_privado.central_autor('ed.retirada.gerir');
  anterior ed_privado.retirada;
  evento painel_privado.auditoria;
  endereco text := nullif(btrim(p_endereco_validado),'');
  resultado jsonb;
begin
  if p_habilitar is null or p_revisao is null or p_requisicao is null then
    raise exception using errcode = '22023', message = 'Configuração de retirada inválida';
  end if;
  perform 1 from public.empresas where id = p_empresa for update;
  if not found then raise exception using errcode = 'P0002', message = 'Empresa inexistente'; end if;
  if not ed_privado.flag_ativa(p_empresa,'ed_ca') then raise insufficient_privilege; end if;
  resultado := jsonb_build_object('habilitada',p_habilitar,'revisao',p_revisao + 1,
    'endereco_alterado',endereco is not null);
  select * into evento from painel_privado.auditoria
    where acao = 'ed.retirada.configurar' and requisicao_id = p_requisicao;
  if found then
    if evento.autor_id = autor and evento.entidade_id = p_empresa::text
      and evento.depois - 'impressao' = resultado
      and evento.depois->>'impressao' is not distinct from encode(sha256(convert_to(endereco,'UTF8')),'hex')
      then return resultado; end if;
    raise exception using errcode = '23505', message = 'Requisição já utilizada';
  end if;
  select * into anterior from ed_privado.retirada where empresa_id = p_empresa;
  if p_revisao is distinct from coalesce(anterior.revisao,0) then
    raise exception using errcode = '23505', message = 'Configuração de retirada desatualizada';
  end if;
  if p_habilitar and coalesce(endereco,anterior.endereco_validado) is null then
    raise exception using errcode = '22023', message = 'Valide o endereço de retirada antes de habilitar';
  end if;
  insert into ed_privado.retirada values(p_empresa,p_habilitar,coalesce(endereco,anterior.endereco_validado),
    case when endereco is null then anterior.validado_em else clock_timestamp() end,
    case when endereco is null then anterior.validado_por else autor end,p_revisao + 1)
    on conflict(empresa_id) do update set retirada_habilitada=excluded.retirada_habilitada,
      endereco_validado=excluded.endereco_validado,validado_em=excluded.validado_em,
      validado_por=excluded.validado_por,revisao=excluded.revisao;
  insert into painel_privado.auditoria(autor_id,escopo,acao,entidade,entidade_id,antes,depois,requisicao_id)
    values(autor,'plataforma','ed.retirada.configurar','empresa',p_empresa::text,
      jsonb_build_object('habilitada',coalesce(anterior.retirada_habilitada,false),'revisao',p_revisao),
      resultado || jsonb_build_object('impressao',encode(sha256(convert_to(endereco,'UTF8')),'hex')),p_requisicao);
  return resultado;
end
$$;

create function public.ed_ca_aprovar_ficha(p_empresa uuid,p_ficha bigint,p_publicacao bigint,
  p_requisicao uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  autor uuid := painel_privado.central_autor('ed.ficha.revisar');
  evento painel_privado.auditoria;
  resultado bigint;
  depois jsonb := jsonb_build_object('ficha',p_ficha,'revisao',p_publicacao+1);
begin
  if p_ficha is null or p_publicacao is null or p_requisicao is null then
    raise exception using errcode = '22023', message = 'Aprovação inválida';
  end if;
  perform 1 from public.empresas where id = p_empresa for update;
  if not ed_privado.flag_ativa(p_empresa,'ed_ca') then raise insufficient_privilege; end if;
  select * into evento from painel_privado.auditoria
    where acao = 'ed.ficha.aprovar' and requisicao_id = p_requisicao;
  if found then
    if evento.autor_id = autor and evento.entidade_id = p_empresa::text and evento.depois = depois
      then return p_publicacao + 1; end if;
    raise exception using errcode = '23505', message = 'Requisição já utilizada';
  end if;
  resultado := ed_privado.aprovar_ficha(p_empresa,p_ficha,p_publicacao,autor);
  insert into painel_privado.auditoria(autor_id,escopo,acao,entidade,entidade_id,antes,depois,requisicao_id)
    values(autor,'plataforma','ed.ficha.aprovar','empresa',p_empresa::text,
      jsonb_build_object('revisao',p_publicacao),depois,p_requisicao);
  return resultado;
end
$$;

create function public.ed_ca_emitir_preview(p_empresa uuid,p_ficha bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare
  autor uuid := painel_privado.central_autor('ed.ficha.revisar');
  token text := replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
begin
  perform 1 from public.empresas where id = p_empresa for update;
  if not ed_privado.flag_ativa(p_empresa,'ed_ca') then raise insufficient_privilege; end if;
  if not exists(select 1 from ed_privado.fichas_revisoes
      where empresa_id=p_empresa and revisao=p_ficha and estado='enviada') then
    raise exception using errcode='P0002', message='Prévia inexistente';
  end if;
  update ed_privado.previews set revogado_em = clock_timestamp()
    where empresa_id = p_empresa and revogado_em is null;
  insert into ed_privado.previews(digest,empresa_id,revisao,emissor)
    values(sha256(decode(token,'hex')),p_empresa,p_ficha,autor);
  insert into painel_privado.auditoria(autor_id,escopo,acao,entidade,entidade_id,depois,requisicao_id)
    values(autor,'plataforma','ed.preview.emitir','empresa',p_empresa::text,
      jsonb_build_object('ficha',p_ficha),gen_random_uuid());
  return token;
end
$$;

create function public.ed_ca_ler_preview(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  autor uuid := painel_privado.central_autor('ed.ficha.revisar');
  resultado jsonb;
begin
  if p_token is not null and p_token collate "C" ~ '^[0-9a-f]{64}$' then
    select jsonb_build_object('nome',f.nome,'segmento',f.segmento,'logo',f.logo_chave,'foto',f.foto_chave)
      into resultado
    from ed_privado.previews p join ed_privado.fichas_revisoes f using(empresa_id,revisao)
    join ed_privado.estabelecimentos e on e.empresa_id=f.empresa_id and e.revisao_vinculo=f.revisao_vinculo
    where p.digest=sha256(decode(p_token,'hex')) and p.revogado_em is null
      and p.expira_em > clock_timestamp() and f.estado='enviada'
      and ed_privado.flag_ativa(p.empresa_id,'ed_ca');
  end if;
  if resultado is null then raise exception using errcode='P0002', message='Prévia inexistente'; end if;
  return resultado;
end
$$;

revoke all on function public.ed_ca_configurar_retirada(uuid,bigint,boolean,text,uuid),
  public.ed_ca_aprovar_ficha(uuid,bigint,bigint,uuid),public.ed_ca_emitir_preview(uuid,bigint),
  public.ed_ca_ler_preview(text) from public,anon,authenticated,service_role;
grant execute on function public.ed_ca_configurar_retirada(uuid,bigint,boolean,text,uuid),
  public.ed_ca_aprovar_ficha(uuid,bigint,bigint,uuid),public.ed_ca_emitir_preview(uuid,bigint),
  public.ed_ca_ler_preview(text) to authenticated;
commit;
