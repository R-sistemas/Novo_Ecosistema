-- Consulta administrativa e vínculo transacional de loja ao namespace ED.
begin;

create function public.ed_ca_lojas(p_busca text,p_cidade uuid,p_pagina integer)
returns table(empresa_id uuid,nome text,cidade_id uuid,setor text,slug text,revisao bigint)
language plpgsql stable security definer set search_path='' as $$
declare caps jsonb := public.ed_ca_contexto()->'capacidades';
begin
  if not (caps ?| array['ed.vinculo.gerir','ed.ficha.revisar','ed.publicacao.gerir','ed.agenda.intervir','ed.retirada.gerir'])
    then raise insufficient_privilege; end if;
  if p_pagina is null or p_pagina not between 1 and 100000 or char_length(coalesce(p_busca,''))>100
    then raise invalid_parameter_value; end if;
  if p_cidade is not null and not ed_privado.ca_cidade_ativa(p_cidade) then raise insufficient_privilege; end if;
  return query select e.id,e.nome,v.cidade_id,v.setor_slug::text,v.slug_publico::text,coalesce(v.revisao_vinculo,0)
    from public.empresas e left join ed_privado.estabelecimentos v on v.empresa_id=e.id
    where (p_cidade is null or p_cidade=v.cidade_id)
      and ((v.empresa_id is null and caps ? 'ed.vinculo.gerir' and not exists (
              select 1 from ed_privado.rollout r where r.empresa_id=e.id and not r.ed_ca))
           or (v.empresa_id is not null and ed_privado.flag_ativa(e.id,'ed_ca') and ed_privado.ca_cidade_ativa(v.cidade_id)))
      and strpos(lower(e.nome),lower(btrim(coalesce(p_busca,''))))>0
    order by e.nome,e.id offset (p_pagina-1)*25 limit 26;
end
$$;

create function public.ed_ca_loja(p_empresa uuid,p_cidade uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  caps jsonb := public.ed_ca_contexto()->'capacidades';
  registro jsonb;
begin
  if not (caps ?| array['ed.vinculo.gerir','ed.ficha.revisar','ed.publicacao.gerir','ed.agenda.intervir','ed.retirada.gerir'])
    then raise insufficient_privilege; end if;
  if not ed_privado.ca_cidade_ativa(p_cidade) or not ed_privado.flag_ativa(p_empresa,'ed_ca') then raise insufficient_privilege; end if;
  select jsonb_build_object('id',v.empresa_id,'cidade',v.cidade_id,'nome',e.nome,'setor',v.setor_slug,'slug',v.slug_publico,
   'vinculo',v.revisao_vinculo,'licenca',st.efetivo,
   'publicacao',case when caps ?| array['ed.ficha.revisar','ed.publicacao.gerir'] then jsonb_build_object('estado',p.estado,'revisao',coalesce(p.revisao,0),'ficha',p.revisao_aprovada,
     'valida',exists(select 1 from ed_privado.fichas_revisoes f where f.empresa_id=v.empresa_id
       and f.revisao=p.revisao_aprovada and f.revisao_vinculo=v.revisao_vinculo and f.estado='aprovada')) end,
   'retirada',case when caps ? 'ed.retirada.gerir' then jsonb_build_object('habilitada',coalesce(r.retirada_habilitada,false),
     'endereco',r.endereco_validado,'validado_em',r.validado_em,'revisao',coalesce(r.revisao,0)) end,
   'agenda',case when caps ? 'ed.agenda.intervir' then jsonb_build_object('revisao',coalesce(a.revisao,0),'fuso',a.fuso,
     'mensagem',a.mensagem_fechamento,'turnos',coalesce((select jsonb_agg(to_jsonb(t)-'empresa_id' order by t.dia_iso,t.ordem)
       from ed_privado.turnos t where t.empresa_id=v.empresa_id),'[]'::jsonb),
     'comando',(select jsonb_build_object('modo',c.modo,'inicio',lower(c.vigencia),'fim',upper(c.vigencia),'motivo',c.motivo)
       from ed_privado.comandos_agenda c where c.empresa_id=v.empresa_id and c.escopo='CA'),
     'excecoes',coalesce((select jsonb_agg(x.dados order by x.dia) from (
       select x.data_local dia,jsonb_build_object('dia',x.data_local,'tipo',x.tipo,'motivo',x.motivo,
         'turnos',(select coalesce(jsonb_agg(jsonb_build_object('inicio',lower(t),'fim',upper(t)) order by lower(t)),'[]'::jsonb)
           from unnest(x.turnos) t)) dados from ed_privado.excecoes_agenda x
       where x.empresa_id=v.empresa_id and x.data_local>=current_date-1 order by x.data_local limit 30) x),'[]'::jsonb)) end)
    into registro
    from ed_privado.estabelecimentos v join public.empresas e on e.id=v.empresa_id
    cross join lateral painel_privado.situacao_empresa(e.id) st
    left join ed_privado.publicacoes p on p.empresa_id=e.id
    left join ed_privado.retirada r on r.empresa_id=e.id
    left join ed_privado.agendas a on a.empresa_id=e.id
    where v.empresa_id=p_empresa and v.cidade_id=p_cidade;
  if registro is null then raise no_data_found; end if;
  return registro;
end
$$;

create function public.ed_ca_vincular(p_empresa uuid,p_origem uuid,p_cidade uuid,p_setor text,p_slug text,
  p_revisao bigint,p_requisicao uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  autor uuid := ed_privado.ca_autor('ed.vinculo.gerir');
  acao constant text := 'ed.vinculo.salvar';
  dados jsonb := jsonb_build_array(p_empresa,p_origem,p_cidade,p_setor,p_slug,p_revisao);
  retorno jsonb;
  antigo ed_privado.estabelecimentos;
  versao bigint;
begin
  if not ed_privado.ca_cidade_ativa(p_cidade) then raise insufficient_privilege; end if;
  if p_revisao is null or p_slug is null or length(p_slug)>63 or length(p_setor)>63
    then raise invalid_parameter_value; end if;
  retorno := ed_privado.ca_replay(autor,acao,p_requisicao,dados);
  perform 1 from public.empresas where id=p_empresa for update;
  if not found then raise no_data_found; end if;
  select * into antigo from ed_privado.estabelecimentos where empresa_id=p_empresa for update;
  if (antigo.cidade_id is not null and (not ed_privado.ca_cidade_ativa(antigo.cidade_id)
       or not ed_privado.flag_ativa(p_empresa,'ed_ca'))) or exists (
         select 1 from ed_privado.rollout r where r.empresa_id=p_empresa and not r.ed_ca)
    then raise insufficient_privilege; end if;
  if retorno is not null then return retorno; end if;
  if (antigo.cidade_id,coalesce(antigo.revisao_vinculo,0)) is distinct from (p_origem,p_revisao)
    then raise unique_violation using message='Vínculo mudou, recarregue'; end if;
  if exists(select 1 from ed_privado.cidades where id=p_cidade and estado='arquivada')
    then raise invalid_parameter_value using message='Cidade arquivada'; end if;
  if (antigo.cidade_id,antigo.setor_slug::text,antigo.slug_publico::text)
      is not distinct from (p_cidade,p_setor,p_slug) then return jsonb_build_object('revisao',p_revisao); end if;
  insert into ed_privado.estabelecimentos(empresa_id,cidade_id,setor_slug,slug_publico)
    values(p_empresa,p_cidade,p_setor,p_slug)
    on conflict(empresa_id) do update set cidade_id=excluded.cidade_id,setor_slug=excluded.setor_slug,slug_publico=excluded.slug_publico
    returning revisao_vinculo into versao;
  return ed_privado.ca_auditar(autor,acao,'empresa',p_empresa,
    jsonb_build_object('cidade',antigo.cidade_id,'setor',antigo.setor_slug,'slug',antigo.slug_publico,'revisao',p_revisao),
    jsonb_build_object('cidade',p_cidade,'setor',p_setor,'slug',p_slug,'revisao',versao),null,p_requisicao,dados);
end
$$;
revoke all on function public.ed_ca_lojas(text,uuid,integer),public.ed_ca_loja(uuid,uuid),
  public.ed_ca_vincular(uuid,uuid,uuid,text,text,bigint,uuid) from public,anon,authenticated,service_role;
grant execute on function public.ed_ca_lojas(text,uuid,integer),public.ed_ca_loja(uuid,uuid),
  public.ed_ca_vincular(uuid,uuid,uuid,text,text,bigint,uuid) to authenticated;
commit;
