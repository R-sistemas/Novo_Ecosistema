begin;
create function public.ed_servico_indexacao(p_alias text,p_caminho text)
returns jsonb language sql stable security definer set search_path='' as $$
  select case
    when p_alias is null then jsonb_build_object('raiz',true)
    when p_caminho is null then (
      select jsonb_build_object('cidade',max(d.cidade),'pwa',bool_or(r.ed_pwa),
        'caminhos',coalesce(jsonb_agg(d.caminho order by d.caminho) filter (
          where ed_privado.flag_ativa(d.empresa_id,'ed_co_canonico')),'[]'))
      from ed_privado.diretorio_4a d join ed_privado.aliases_cidade a on a.alias=d.alias
      join ed_privado.rollout r on r.cidade_id=a.cidade_id
      where d.alias=p_alias having count(*)>0)
    else (
      select jsonb_build_object('cidade',d.cidade,'descricao',f.descricao)
      from ed_privado.diretorio_4a d
      join ed_privado.publicacoes p on p.empresa_id=d.empresa_id
      join ed_privado.fichas_revisoes f on f.empresa_id=d.empresa_id and f.revisao=p.revisao_aprovada
      where d.alias=p_alias and d.caminho=p_caminho and ed_privado.flag_ativa(d.empresa_id,'ed_co_canonico'))
  end
$$;
create function public.ed_servico_pwa_raiz()
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from ed_privado.diretorio_4a d
    join ed_privado.aliases_cidade a on a.alias=d.alias
    join ed_privado.rollout r on r.cidade_id=a.cidade_id where r.ed_pwa)
$$;
revoke all on function public.ed_servico_indexacao(text,text),public.ed_servico_pwa_raiz() from public,anon,authenticated,service_role;
grant execute on function public.ed_servico_indexacao(text,text),public.ed_servico_pwa_raiz() to service_role;
commit;
