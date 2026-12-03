-- Gestão comercial: campos controlados, rascunho e submissão isolados por empresa.
begin;
create table ed_privado.segmentos (
  codigo text primary key,
  rotulo text not null unique
);
insert into ed_privado.segmentos values
  ('restaurante','Restaurante'),('lanchonete','Lanchonete'),('padaria','Padaria e confeitaria'),
  ('cafe','Café'),('mercado','Mercado e mercearia'),('pizzaria','Pizzaria'),
  ('doces','Doces e sobremesas'),('outros','Outros comércios');
alter table ed_privado.segmentos enable row level security;
revoke all on ed_privado.segmentos from public,anon,authenticated,service_role;

alter table ed_privado.fichas_revisoes
  add column segmento_codigo text references ed_privado.segmentos(codigo),
  add column bairro text check (char_length(bairro)<=100),
  add column descricao text check (char_length(descricao)<=600),
  add column endereco_comercial jsonb check (jsonb_typeof(endereco_comercial)='object'),
  add column telefone_comercial text check (telefone_comercial collate "C" ~ '^\+[1-9][0-9]{7,14}$'),
  add column exibir_telefone boolean not null default false,
  add column whatsapp_comercial text check (whatsapp_comercial collate "C" ~ '^\+[1-9][0-9]{7,14}$'),
  add check (not exibir_telefone or telefone_comercial is not null);

create or replace function ed_privado.congelar_revisao()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.estado = 'rascunho' then return new; end if;
  elsif tg_op = 'DELETE' then
    if old.estado = 'rascunho' then return old; end if;
  elsif (new.empresa_id,new.revisao,new.revisao_vinculo,new.autor_id,new.criado_em)
    is not distinct from (old.empresa_id,old.revisao,old.revisao_vinculo,old.autor_id,old.criado_em) then
    if old.estado = 'rascunho' and new.estado in ('rascunho','enviada') then return new; end if;
    if to_jsonb(new)-'estado' = to_jsonb(old)-'estado'
      and ((old.estado='enviada' and new.estado in ('reprovada','aprovada','substituida'))
        or (old.estado='aprovada' and new.estado='substituida')) then return new; end if;
  end if;
  raise exception using errcode = '23514', message = 'Revisão congelada ou transição inválida';
end
$$;

create function ed_privado.cg_autor(p_empresa uuid,p_flag text,p_escrita boolean default true)
returns uuid language plpgsql stable set search_path='' as $$
declare contexto jsonb;
begin
  if p_empresa is null then raise insufficient_privilege; end if;
  if p_escrita then contexto:=public.painel_contexto_operacional(p_empresa);
  else contexto:=public.painel_contexto_sessao(p_empresa); end if;
  if contexto->>'escopo' is distinct from 'loja' or not coalesce(contexto->'perfis' ? 'gestor',false)
    or (p_flag is not null and not ed_privado.flag_ativa(p_empresa,p_flag)) then
    raise insufficient_privilege;
  end if;
  return auth.uid();
end
$$;

create function ed_privado.cg_auditar(p_autor uuid,p_empresa uuid,p_acao text,p_antes jsonb,
  p_depois jsonb,p_requisicao uuid,p_dados jsonb)
returns jsonb language plpgsql set search_path='' as $$
begin
  insert into painel_privado.auditoria(autor_id,escopo,empresa_id,acao,entidade,entidade_id,antes,depois,requisicao_id)
    values(p_autor,'loja',p_empresa,p_acao,'empresa',p_empresa::text,p_antes,
      p_depois||jsonb_build_object('impressao',ed_privado.ca_impressao(p_dados)),p_requisicao);
  return p_depois;
end
$$;

create function public.ed_cg_contexto(p_empresa uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  autor uuid := ed_privado.cg_autor(p_empresa,null,false);
  ficha boolean := ed_privado.flag_ativa(p_empresa,'ed_cg');
  agenda boolean := ed_privado.flag_ativa(p_empresa,'ed_agenda');
  resultado jsonb;
begin
  if not (ficha or agenda) then return jsonb_build_object('ficha',false,'agenda',false); end if;
  select jsonb_build_object('ficha',ficha,'agenda',agenda,'vinculada',v.empresa_id is not null,
    'retirada',coalesce(r.retirada_habilitada and r.validado_em is not null,false),
    'entrega',e.oferece_entrega,'suspensa',st.efetivo in ('bloqueada_total','bloqueada_parcial'))
    into resultado
  from public.empresas e left join ed_privado.estabelecimentos v on v.empresa_id=e.id
  left join ed_privado.retirada r on r.empresa_id=e.id
  cross join lateral painel_privado.situacao_empresa(e.id) st where e.id=p_empresa;
  return resultado;
end
$$;

create function public.ed_cg_ficha(p_empresa uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare resultado jsonb;
begin
  perform ed_privado.cg_autor(p_empresa,'ed_cg',false);
  select jsonb_build_object('revisao',coalesce(f.revisao,0),'estado',f.estado,
    'publicacao',p.estado,'publicada',p.revisao_aprovada,
    'dados',case when f.revisao is not null then jsonb_build_object('nome',f.nome,'segmento',f.segmento_codigo,
      'bairro',f.bairro,'descricao',f.descricao,'endereco',f.endereco_comercial,'telefone',f.telefone_comercial,
      'exibir_telefone',f.exibir_telefone,'whatsapp',f.whatsapp_comercial,'logo',f.logo_chave,'foto',f.foto_chave)
      else jsonb_build_object('nome',e.nome) end,
    'motivo',(select a.motivo from painel_privado.auditoria a where a.acao='ed.ficha.reprovar'
      and a.entidade_id=e.id::text and a.depois->>'ficha'=f.revisao::text order by a.ocorrido_em desc limit 1),
    'segmentos',(select jsonb_agg(jsonb_build_object('codigo',s.codigo,'rotulo',s.rotulo) order by s.rotulo) from ed_privado.segmentos s))
      into resultado from public.empresas e
    left join ed_privado.publicacoes p on p.empresa_id=e.id
    left join lateral (select * from ed_privado.fichas_revisoes f where f.empresa_id=e.id order by f.revisao desc limit 1) f on true
    where e.id=p_empresa;
  return resultado;
end
$$;

create function ed_privado.cg_endereco(p_endereco jsonb)
returns jsonb language plpgsql immutable set search_path='' as $$
declare campo text;
begin
  if p_endereco is null or p_endereco='null'::jsonb then return null; end if;
  if jsonb_typeof(p_endereco)<>'object' or not p_endereco ?& array['logradouro','numero','bairro','cidade','uf','cep']
    then raise invalid_parameter_value; end if;
  for campo in select jsonb_object_keys(p_endereco) loop
    if campo not in ('logradouro','numero','bairro','cidade','uf','cep','complemento')
       or jsonb_typeof(p_endereco->campo)<>'string'
       or char_length(btrim(p_endereco->>campo)) not between 1 and 120 then raise invalid_parameter_value; end if;
  end loop;
  if p_endereco->>'cep' !~ '^[0-9]{8}$' or p_endereco->>'uf' !~
    '^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$'
    then raise invalid_parameter_value; end if;
  return p_endereco;
end
$$;

create function public.ed_cg_salvar_ficha(p_empresa uuid,p_base bigint,p_dados jsonb,p_enviar boolean,p_requisicao uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  autor uuid := ed_privado.cg_autor(p_empresa,'ed_cg');
  acao constant text := 'ed.cg.ficha';
  requisicao jsonb := jsonb_build_array(p_empresa,p_base,p_dados,p_enviar);
  retorno jsonb;
  atual bigint;
  vinculo bigint;
  rotulo text;
  estado text := case when p_enviar then 'enviada' else 'rascunho' end;
begin
  if p_base is null or p_enviar is null or jsonb_typeof(p_dados) is distinct from 'object'
     or octet_length(p_dados::text)>8000
     or exists(select 1 from jsonb_object_keys(p_dados) k where k not in (
       'nome','segmento','bairro','descricao','endereco','telefone','exibir_telefone','whatsapp','logo','foto'))
     or exists(select 1 from jsonb_each(p_dados) d where
       (d.key not in ('endereco','exibir_telefone') and jsonb_typeof(d.value) not in ('string','null'))
       or (d.key='exibir_telefone' and jsonb_typeof(d.value)<>'boolean')) then
    raise invalid_parameter_value;
  end if;
  retorno := ed_privado.ca_replay(autor,acao,p_requisicao,requisicao);
  if retorno is not null then return retorno; end if;
  perform 1 from public.empresas where id=p_empresa for update;
  perform ed_privado.cg_autor(p_empresa,'ed_cg');
  select revisao_vinculo into vinculo from ed_privado.estabelecimentos where empresa_id=p_empresa for share;
  if not found then raise invalid_parameter_value using message='Vínculo com cidade necessário'; end if;
  select coalesce(max(revisao),0) into atual from ed_privado.fichas_revisoes where empresa_id=p_empresa;
  if p_base<>atual then raise unique_violation using message='Ficha alterada, recarregue'; end if;
  select s.rotulo into rotulo from ed_privado.segmentos s where s.codigo=p_dados->>'segmento';
  if rotulo is null then raise invalid_parameter_value using message='Segmento inválido'; end if;
  if p_enviar and p_dados->>'logo' is null and p_dados->>'foto' is null then
    raise invalid_parameter_value using message='Inclua o logotipo ou a foto antes de enviar';
  end if;
  insert into ed_privado.fichas_revisoes(empresa_id,revisao,revisao_vinculo,autor_id,nome,segmento,
    segmento_codigo,bairro,descricao,endereco_comercial,telefone_comercial,exibir_telefone,whatsapp_comercial,logo_chave,foto_chave)
    values(p_empresa,atual+1,vinculo,autor,btrim(p_dados->>'nome'),rotulo,p_dados->>'segmento',
      nullif(btrim(p_dados->>'bairro'),''),nullif(btrim(p_dados->>'descricao'),''),ed_privado.cg_endereco(p_dados->'endereco'),
      p_dados->>'telefone',coalesce((p_dados->>'exibir_telefone')::boolean,false),p_dados->>'whatsapp',
      p_dados->>'logo',p_dados->>'foto');
  if p_enviar then
    update ed_privado.fichas_revisoes f set estado='substituida' where f.empresa_id=p_empresa and f.estado='enviada';
    update ed_privado.previews p set revogado_em=clock_timestamp() where p.empresa_id=p_empresa and p.revogado_em is null;
    update ed_privado.fichas_revisoes set estado='enviada' where empresa_id=p_empresa and revisao=atual+1;
  end if;
  return ed_privado.cg_auditar(autor,p_empresa,acao,jsonb_build_object('revisao',atual),
    jsonb_build_object('revisao',atual+1,'estado',estado),p_requisicao,requisicao);
end
$$;
revoke all on function ed_privado.cg_autor(uuid,text,boolean),ed_privado.cg_auditar(uuid,uuid,text,jsonb,jsonb,uuid,jsonb),
  ed_privado.cg_endereco(jsonb),public.ed_cg_contexto(uuid),public.ed_cg_ficha(uuid),
  public.ed_cg_salvar_ficha(uuid,bigint,jsonb,boolean,uuid) from public,anon,authenticated,service_role;
grant execute on function public.ed_cg_contexto(uuid),public.ed_cg_ficha(uuid),
  public.ed_cg_salvar_ficha(uuid,bigint,jsonb,boolean,uuid) to authenticated;

-- A mesma prévia CA, com os dados que dependem de moderação.
alter function public.ed_ca_ler_preview(text) rename to ed_ca_ler_preview_base;
alter function public.ed_ca_ler_preview_base(text) set schema ed_privado;
revoke all on function ed_privado.ed_ca_ler_preview_base(text) from public,anon,authenticated,service_role;
create function public.ed_ca_ler_preview(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare previa jsonb:=ed_privado.ed_ca_ler_preview_base(p_token); campos jsonb;
begin
  select jsonb_build_object('bairro',f.bairro,'descricao',f.descricao,
    'telefone',case when f.exibir_telefone then f.telefone_comercial end,
    'whatsapp_pos_pedido',f.whatsapp_comercial)
    into campos from ed_privado.fichas_revisoes f
    where f.empresa_id=(previa->>'empresa')::uuid and f.revisao=(previa->>'ficha')::bigint;
  return previa||coalesce(campos,'{}'::jsonb);
end
$$;
revoke all on function public.ed_ca_ler_preview(text) from public,anon,authenticated,service_role;
grant execute on function public.ed_ca_ler_preview(text) to authenticated;
commit;
