begin;
create view ed_privado.diretorio_4a as
select l.alias::text alias,l.cidade,l.revisao,l.caminho,l.nome,l.segmento,f.bairro,l.estado,l.empresa_id,
  e.cardapio_slug slug_co,l.logo,l.foto
from ed_privado.lojas_publicaveis l
join ed_privado.rollout r on r.cidade_id=l.cidade_id and r.ed_publica
join public.empresas e on e.id=l.empresa_id and length(e.cardapio_slug) between 1 and 160
join ed_privado.publicacoes p on p.empresa_id=l.empresa_id
join ed_privado.fichas_revisoes f on f.empresa_id=p.empresa_id and f.revisao=p.revisao_aprovada;
do $$
begin
  create collation ed_privado.ordenacao_ed (provider=icu,locale='pt-BR');
exception when feature_not_supported then
  create collation ed_privado.ordenacao_ed from pg_catalog."C";
end
$$;
revoke all on ed_privado.diretorio_4a from public,anon,authenticated,service_role;
create function ed_privado.nome_busca(p_nome text)
returns text language sql immutable strict set search_path='' as $$
  select lower(translate(normalize(p_nome,NFD),
    chr(768)||chr(769)||chr(770)||chr(771)||chr(776)||chr(807)||chr(778)||chr(772),''))
$$;
create function public.ed_servico_cidades_publicas()
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('alias',v.alias,'nome',v.cidade) order by v.cidade collate ed_privado.ordenacao_ed,v.alias),'[]')
  from (select distinct alias,cidade from ed_privado.diretorio_4a) v
$$;
create function public.ed_servico_diretorio_pagina(p_alias text,p_busca text,p_cursor text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare busca text:=ed_privado.nome_busca(btrim(coalesce(p_busca,'')));
  linha ed_privado.diretorio_4a;
  depois jsonb;
  lista jsonb:='[]';
  proximo text;
  nome_anterior text;
  caminho_anterior text;
  busca_digest text:=encode(sha256(convert_to(busca,'UTF8')),'hex');
begin
  if p_alias is null or p_alias collate "C" !~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'
    or char_length(busca)>100 or (p_cursor is not null and  (length(p_cursor)>384 or p_cursor collate "C" !~ '^[A-Za-z0-9_-]+$'))
    then raise invalid_parameter_value; end if;
  select * into linha from ed_privado.diretorio_4a where alias=p_alias limit 1;
  if not found then return null; end if;
  if p_cursor is not null then
    begin
      depois:=convert_from(decode(translate(p_cursor,'-_','+/')||repeat('=',(4-length(p_cursor)%4)%4),'base64'),'UTF8')::jsonb;
      if jsonb_typeof(depois) is distinct from 'array' or depois->>0 is distinct from p_alias
        or depois->>1 is distinct from busca_digest
        or depois->>2 is distinct from linha.revisao::text
        or coalesce(depois->>3,'') collate "C" !~ '^[0-9a-f]{64}$' then raise invalid_parameter_value; end if;
      select d.caminho,ed_privado.nome_busca(d.nome) into caminho_anterior,nome_anterior
      from ed_privado.diretorio_4a d
      where d.alias=p_alias and strpos(ed_privado.nome_busca(d.nome),busca)>0
        and encode(sha256(convert_to(d.caminho,'UTF8')),'hex')=depois->>3;
      if not found then raise invalid_parameter_value; end if;
    exception when others then raise invalid_parameter_value using message='Cursor inválido'; end;
  end if;
  select coalesce(jsonb_agg(to_jsonb(q)-'ordem' order by q.ordem collate ed_privado.ordenacao_ed,q.caminho collate "C"),'[]') into lista
  from (select caminho,nome,segmento,bairro,estado,slug_co,logo,foto,ed_privado.nome_busca(nome) ordem
    from ed_privado.diretorio_4a where alias=p_alias and strpos(ed_privado.nome_busca(nome),busca)>0
      and (caminho_anterior is null or (ed_privado.nome_busca(nome) collate ed_privado.ordenacao_ed,caminho collate "C")
        >(nome_anterior collate ed_privado.ordenacao_ed,caminho_anterior collate "C"))
    order by ed_privado.nome_busca(nome) collate ed_privado.ordenacao_ed,caminho collate "C" limit 25) q;
  if jsonb_array_length(lista)>24 then
    lista:=lista-24;
    proximo:=translate(encode(convert_to(jsonb_build_array(p_alias,busca_digest,linha.revisao,encode(sha256(convert_to(lista->23->>'caminho','UTF8')),'hex'))::text,'UTF8'),'base64'),E'+/=\n','-_');
  end if;
  return jsonb_build_object('cidade',jsonb_build_object('alias',linha.alias,'nome',linha.cidade),'lojas',lista,'proximo_cursor',proximo);
end
$$;
revoke all on function ed_privado.nome_busca(text),public.ed_servico_cidades_publicas(),public.ed_servico_diretorio_pagina(text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.ed_servico_cidades_publicas(),public.ed_servico_diretorio_pagina(text,text,text) to service_role;
commit;
