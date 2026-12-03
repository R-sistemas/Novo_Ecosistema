-- Habilitação da área administrativa e auditoria compartilhada pelas operações ED.
begin;
create table ed_privado.ca_controle (
  unica boolean primary key default true check (unica),
  ed_ca boolean not null default false
);
alter table ed_privado.ca_controle enable row level security;
revoke all on ed_privado.ca_controle from public,anon,authenticated,service_role;

create function ed_privado.ca_ativa()
returns boolean language sql stable set search_path='' as $$
  select coalesce((select ed_ca from ed_privado.ca_controle where unica),false)
$$;

-- Preserva a regra de precedência e fecha também as RPCs da Fase 1 quando a CA está desligada.
alter function ed_privado.flag_ativa(uuid,text) rename to flag_por_escopo;
create function ed_privado.flag_ativa(p_empresa uuid,p_flag text)
returns boolean language sql stable set search_path='' as $$
  select (p_flag <> 'ed_ca' or ed_privado.ca_ativa()) and ed_privado.flag_por_escopo(p_empresa,p_flag)
$$;

create function ed_privado.ca_cidade_ativa(p_cidade uuid)
returns boolean language sql stable set search_path='' as $$
  select coalesce((select ed_ca from ed_privado.rollout where cidade_id=p_cidade),false)
$$;

create function ed_privado.ca_autor(p_capacidade text,p_empresa uuid default null)
returns uuid language plpgsql stable set search_path='' as $$
declare autor uuid := painel_privado.central_autor(p_capacidade);
begin
  if not ed_privado.ca_ativa()
    or (p_empresa is not null and not ed_privado.flag_ativa(p_empresa,'ed_ca')) then
    raise insufficient_privilege;
  end if;
  return autor;
end
$$;

create function public.ed_ca_contexto()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare capacidades jsonb;
begin
  perform painel_privado.central_autor('central.sessao');
  select coalesce(jsonb_agg(v order by v),'[]'::jsonb) into capacidades
  from jsonb_array_elements_text(public.painel_contexto_sessao(null)->'capacidades') v
  where v in ('ed.cidade.gerir','ed.vinculo.gerir','ed.ficha.revisar','ed.publicacao.gerir',
    'ed.agenda.intervir','ed.auditoria.ler','ed.metricas.ler','ed.retirada.gerir');
  return jsonb_build_object('ativa',ed_privado.ca_ativa() and jsonb_array_length(capacidades)>0,
    'capacidades',case when ed_privado.ca_ativa() then capacidades else '[]'::jsonb end);
end
$$;

create function ed_privado.ca_impressao(p_dados jsonb)
returns text language sql immutable set search_path='' as $$
  select encode(sha256(convert_to(p_dados::text,'UTF8')),'hex')
$$;

create function ed_privado.ca_replay(p_autor uuid,p_acao text,p_requisicao uuid,p_dados jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare evento painel_privado.auditoria;
begin
  if p_requisicao is null then raise invalid_parameter_value; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_acao || p_requisicao::text,44102));
  select * into evento from painel_privado.auditoria where acao=p_acao and requisicao_id=p_requisicao;
  if not found then return null; end if;
  if evento.autor_id <> p_autor or evento.depois->>'impressao' is distinct from ed_privado.ca_impressao(p_dados)
    then raise unique_violation using message='Requisição já utilizada'; end if;
  return evento.depois-'impressao';
end
$$;

create function ed_privado.ca_auditar(p_autor uuid,p_acao text,p_entidade text,p_alvo uuid,p_antes jsonb,
  p_depois jsonb,p_motivo text,p_requisicao uuid,p_dados jsonb)
returns jsonb language plpgsql set search_path='' as $$
begin
  insert into painel_privado.auditoria(autor_id,escopo,acao,entidade,entidade_id,antes,depois,motivo,requisicao_id)
    values(p_autor,'plataforma',p_acao,p_entidade,p_alvo::text,p_antes,
      p_depois||jsonb_build_object('impressao',ed_privado.ca_impressao(p_dados)),p_motivo,p_requisicao);
  return p_depois;
end
$$;
revoke all on all functions in schema ed_privado from public,anon,authenticated,service_role;
revoke all on function public.ed_ca_contexto() from public,anon,authenticated,service_role;
grant execute on function public.ed_ca_contexto() to authenticated;
commit;
