-- Caixa de moderação, reprovação e estado editorial sobre a publicação da Fase 1.
begin;

create function public.ed_ca_envios(p_cidade uuid,p_pagina integer)
returns table(empresa_id uuid,nome text,cidade text,segmento text,ficha bigint,publicacao bigint)
language plpgsql stable security definer set search_path='' as $$
begin
  perform ed_privado.ca_autor('ed.ficha.revisar');
  if p_pagina is null or p_pagina not between 1 and 100000 then raise invalid_parameter_value; end if;
  if p_cidade is not null and not ed_privado.ca_cidade_ativa(p_cidade) then raise insufficient_privilege; end if;
  return query select f.empresa_id,f.nome,c.nome_exibicao,f.segmento,f.revisao,coalesce(p.revisao,0)
    from ed_privado.fichas_revisoes f join ed_privado.estabelecimentos v on v.empresa_id=f.empresa_id
      and v.revisao_vinculo=f.revisao_vinculo
    join ed_privado.cidades c on c.id=v.cidade_id
    left join ed_privado.publicacoes p on p.empresa_id=v.empresa_id
    where f.estado='enviada' and ed_privado.ca_cidade_ativa(c.id)
      and ed_privado.flag_ativa(v.empresa_id,'ed_ca') and (p_cidade is null or c.id=p_cidade)
    order by f.criado_em,f.empresa_id,f.revisao offset (p_pagina-1)*25 limit 26;
end
$$;

create function public.ed_ca_reprovar(p_empresa uuid,p_ficha bigint,p_publicacao bigint,p_motivo text,p_requisicao uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  autor uuid := ed_privado.ca_autor('ed.ficha.revisar',p_empresa);
  acao constant text := 'ed.ficha.reprovar';
  dados jsonb := jsonb_build_array(p_empresa,p_ficha,p_publicacao,btrim(p_motivo));
  retorno jsonb;
  versao bigint;
begin
  if p_motivo is null or char_length(btrim(p_motivo)) not between 1 and 240 then raise invalid_parameter_value; end if;
  retorno := ed_privado.ca_replay(autor,acao,p_requisicao,dados);
  if retorno is not null then return retorno; end if;
  perform 1 from public.empresas where id=p_empresa for update;
  perform ed_privado.ca_autor('ed.ficha.revisar',p_empresa);
  select revisao into versao from ed_privado.publicacoes where empresa_id=p_empresa;
  if coalesce(versao,0) is distinct from p_publicacao then raise unique_violation; end if;
  update ed_privado.fichas_revisoes f set estado='reprovada' from ed_privado.estabelecimentos v
    where f.empresa_id=p_empresa and f.revisao=p_ficha and f.estado='enviada'
      and v.empresa_id=f.empresa_id and v.revisao_vinculo=f.revisao_vinculo;
  if not found then raise unique_violation; end if;
  update ed_privado.previews set revogado_em=clock_timestamp()
    where empresa_id=p_empresa and revisao=p_ficha and revogado_em is null;
  return ed_privado.ca_auditar(autor,acao,'empresa',p_empresa,jsonb_build_object('estado','enviada','ficha',p_ficha),
    jsonb_build_object('estado','reprovada','ficha',p_ficha),btrim(p_motivo),p_requisicao,dados);
end
$$;

create function public.ed_ca_publicar(p_empresa uuid,p_revisao bigint,p_estado text,p_motivo text,p_requisicao uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  autor uuid := ed_privado.ca_autor('ed.publicacao.gerir',p_empresa);
  acao constant text := 'ed.publicacao.alterar';
  dados jsonb := jsonb_build_array(p_empresa,p_revisao,p_estado,btrim(p_motivo));
  retorno jsonb;
  anterior ed_privado.publicacoes;
begin
  if p_estado is null or p_estado not in ('publicada','despublicada') or p_motivo is null
    or char_length(btrim(p_motivo)) not between 1 and 240 then raise invalid_parameter_value; end if;
  retorno := ed_privado.ca_replay(autor,acao,p_requisicao,dados);
  if retorno is not null then return retorno; end if;
  perform 1 from public.empresas where id=p_empresa for update;
  perform ed_privado.ca_autor('ed.publicacao.gerir',p_empresa);
  select * into anterior from ed_privado.publicacoes where empresa_id=p_empresa for update;
  if not found then raise no_data_found; end if;
  if anterior.revisao is distinct from p_revisao then raise unique_violation; end if;
  if p_estado='publicada' and not exists (
    select 1 from ed_privado.fichas_revisoes f join ed_privado.estabelecimentos v
      on v.empresa_id=f.empresa_id and v.revisao_vinculo=f.revisao_vinculo
    where f.empresa_id=p_empresa and f.revisao=anterior.revisao_aprovada and f.estado='aprovada'
  ) then raise unique_violation using message='Aprovação necessária para este endereço'; end if;
  update ed_privado.publicacoes set estado=p_estado,revisao=revisao+1,autor_id=autor,atualizado_em=clock_timestamp()
    where empresa_id=p_empresa;
  return ed_privado.ca_auditar(autor,acao,'empresa',p_empresa,
    jsonb_build_object('estado',anterior.estado,'revisao',p_revisao),
    jsonb_build_object('estado',p_estado,'revisao',p_revisao+1),btrim(p_motivo),p_requisicao,dados);
end
$$;

revoke all on function public.ed_ca_envios(uuid,integer),public.ed_ca_reprovar(uuid,bigint,bigint,text,uuid),
  public.ed_ca_publicar(uuid,bigint,text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.ed_ca_envios(uuid,integer),public.ed_ca_reprovar(uuid,bigint,bigint,text,uuid),
  public.ed_ca_publicar(uuid,bigint,text,text,uuid) to authenticated;
alter function public.ed_ca_ler_preview(text) set schema ed_privado;
revoke all on function ed_privado.ed_ca_ler_preview(text) from public,anon,authenticated,service_role;
create function public.ed_ca_ler_preview(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  campos jsonb := ed_privado.ed_ca_ler_preview(p_token);
  contexto jsonb;
begin
  select jsonb_build_object('empresa',t.empresa_id,'ficha',t.revisao,'publicacao',coalesce(p.revisao,0),
    'expira_em',t.expira_em,'vinculo',f.revisao_vinculo) into contexto
    from ed_privado.previews t join ed_privado.fichas_revisoes f using(empresa_id,revisao)
    left join ed_privado.publicacoes p on p.empresa_id=t.empresa_id
    where t.digest=sha256(decode(p_token,'hex')) and t.revogado_em is null and t.expira_em>clock_timestamp()
      and f.estado='enviada';
  if contexto is null then raise no_data_found; end if;
  return campos||contexto;
end
$$;
revoke all on function public.ed_ca_ler_preview(text) from public,anon,authenticated,service_role;
grant execute on function public.ed_ca_ler_preview(text) to authenticated;

commit;
