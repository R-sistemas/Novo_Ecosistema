-- Resolução exata do endereço pela publicação e pelo vínculo atuais.
begin;

create function ed_privado.co_contexto(p_alias text,p_caminho text)
returns table(empresa_id uuid,slug_co text,estado text,nome text,logo text,foto text)
language sql stable set search_path='' as $$
  select v.empresa_id,e.cardapio_slug,coalesce(d.estado,'indisponivel'),d.nome,d.logo,d.foto
  from ed_privado.estabelecimentos v
  join ed_privado.cidades c on c.id=v.cidade_id and c.estado='habilitada'
  join ed_privado.aliases_cidade a on a.cidade_id=c.id and a.estado='canonico'
  join ed_privado.rollout r on r.cidade_id=c.id and r.ed_publica
  join public.empresas e on e.id=v.empresa_id and e.cardapio_slug is not null
  join ed_privado.publicacoes p on p.empresa_id=v.empresa_id
  join ed_privado.fichas_revisoes f on f.empresa_id=v.empresa_id and f.revisao=p.revisao_aprovada
    and f.revisao_vinculo=v.revisao_vinculo and f.estado='aprovada'
  left join ed_privado.diretorio_4a d on d.empresa_id=v.empresa_id
  where a.alias=p_alias and '/'||concat_ws('/',v.setor_slug,v.slug_publico)=p_caminho
    and ed_privado.flag_ativa(v.empresa_id,'ed_publica')
    and ed_privado.flag_ativa(v.empresa_id,'ed_co_canonico')
$$;

create function public.ed_servico_co_canonico(p_alias text,p_caminho text,p_pedido uuid,p_mesa uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare loja record; mesa_numero integer;
begin
  select * into loja from ed_privado.co_contexto(p_alias,p_caminho);
  if not found then return null; end if;
  if p_mesa is not null then
    select m.numero into mesa_numero from public.mesas_cardapio m
      where m.empresa_id=loja.empresa_id and m.token=p_mesa;
    if not found then return null; end if;
  end if;
  if p_pedido is not null and not exists(
    select 1 from public.pedidos_online p where p.empresa_id=loja.empresa_id and p.id=p_pedido
      and (mesa_numero is null or p.mesa=mesa_numero)) then return null; end if;
  if loja.estado='indisponivel' then
    if p_pedido is null and p_mesa is null then return jsonb_build_object('estado','indisponivel','slug_co',loja.slug_co); end if;
    return jsonb_build_object('estado','acompanhamento','slug_co',loja.slug_co);
  end if;
  return jsonb_build_object('estado',loja.estado,'slug_co',loja.slug_co,'nome',loja.nome,
    'logo',loja.logo,'foto',loja.foto);
end
$$;

-- Mantém busca, paginação e revisão da 4A. O CTA usa a mesma elegibilidade do resolver.
alter function public.ed_servico_diretorio_pagina(text,text,text) rename to ed_diretorio_pagina_base;
alter function public.ed_diretorio_pagina_base(text,text,text) set schema ed_privado;
create function public.ed_servico_diretorio_pagina(p_alias text,p_busca text,p_cursor text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare dados jsonb:=ed_privado.ed_diretorio_pagina_base(p_alias,p_busca,p_cursor);
begin
  if dados is null then return null; end if;
  return jsonb_set(dados,'{lojas}',coalesce((
    select jsonb_agg(item||jsonb_build_object('co_canonico',ed_privado.flag_ativa(d.empresa_id,'ed_co_canonico'))
      order by posicao)
    from jsonb_array_elements(dados->'lojas') with ordinality lista(item,posicao)
    join ed_privado.diretorio_4a d on d.alias=p_alias and d.caminho=item->>'caminho'
  ),'[]'::jsonb));
end
$$;
revoke all on function ed_privado.co_contexto(text,text),ed_privado.ed_diretorio_pagina_base(text,text,text),
  public.ed_servico_co_canonico(text,text,uuid,uuid),public.ed_servico_diretorio_pagina(text,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.ed_servico_co_canonico(text,text,uuid,uuid),
  public.ed_servico_diretorio_pagina(text,text,text) to service_role;
commit;
