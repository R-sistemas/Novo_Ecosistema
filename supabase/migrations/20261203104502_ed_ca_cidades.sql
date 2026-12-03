-- Cadastro de município verificado pelo gateway CA e edição com revisão.
begin;
alter table ed_privado.cidades add column nome_ibge text
  check (char_length(btrim(nome_ibge)) between 1 and 100);

create function public.ed_ca_cidade_autor()
returns uuid language sql stable security definer set search_path='' as $$
  select ed_privado.ca_autor('ed.cidade.gerir')
$$;

create function public.ed_ca_cidades()
returns table(id uuid,municipio_ibge integer,uf text,nome_exibicao text,nome_ibge text,estado text,alias text,revisao bigint)
language plpgsql stable security definer set search_path='' as $$
begin
  if not (public.ed_ca_contexto()->>'ativa')::boolean then raise insufficient_privilege; end if;
  return query select c.id,c.municipio_ibge,c.uf,c.nome_exibicao,c.nome_ibge,c.estado,a.alias::text,c.revisao
    from ed_privado.cidades c join ed_privado.rollout r on r.cidade_id=c.id and r.ed_ca
    left join ed_privado.aliases_cidade a on a.cidade_id=c.id and a.estado='canonico'
    order by c.nome_exibicao,c.id;
end
$$;

create function public.ed_servico_criar_cidade(p_autor uuid,p_ibge integer,p_uf text,p_nome_ibge text,
  p_nome text,p_alias text,p_requisicao uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  acao constant text := 'ed.cidade.criar';
  dados jsonb := jsonb_build_array(p_ibge,p_uf,p_nome_ibge,p_nome,p_alias);
  retorno jsonb;
  alvo uuid;
begin
  if not ed_privado.ca_ativa() or not exists (
    select 1 from painel_privado.vinculos_centrais vc
    join painel_privado.capacidades_por_papel cp on cp.papel=vc.papel
    where vc.usuario_id=p_autor and cp.capacidade='ed.cidade.gerir'
  ) then raise insufficient_privilege; end if;
  if p_nome_ibge is null or p_alias is null or char_length(p_alias)>63 then raise invalid_parameter_value; end if;
  retorno := ed_privado.ca_replay(p_autor,acao,p_requisicao,dados);
  if retorno is not null then return retorno; end if;
  insert into ed_privado.cidades(municipio_ibge,uf,nome_exibicao,nome_ibge)
    values(p_ibge,p_uf,btrim(coalesce(nullif(btrim(p_nome),''),p_nome_ibge)),btrim(p_nome_ibge))
    returning id into alvo;
  insert into ed_privado.aliases_cidade(alias,cidade_id,estado) values(p_alias,alvo,'canonico');
  insert into ed_privado.rollout(cidade_id,ed_ca) values(alvo,true);
  return ed_privado.ca_auditar(p_autor,acao,'cidade',alvo,null,
    jsonb_build_object('id',alvo,'ibge',p_ibge,'uf',p_uf,'alias',p_alias,'estado','rascunho'),null,p_requisicao,dados);
end
$$;

create function public.ed_ca_editar_cidade(p_cidade uuid,p_revisao bigint,p_nome text,p_estado text,p_requisicao uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  autor uuid := ed_privado.ca_autor('ed.cidade.gerir');
  acao constant text := 'ed.cidade.editar';
  dados jsonb := jsonb_build_array(p_cidade,p_revisao,p_nome,p_estado);
  retorno jsonb;
  anterior ed_privado.cidades;
begin
  if not ed_privado.ca_cidade_ativa(p_cidade) then raise insufficient_privilege; end if;
  retorno := ed_privado.ca_replay(autor,acao,p_requisicao,dados);
  if retorno is not null then return retorno; end if;
  select * into anterior from ed_privado.cidades where id=p_cidade for update;
  if anterior.revisao is distinct from p_revisao or p_revisao is null then
    raise unique_violation using message='Cidade mudou, recarregue';
  end if;
  if p_estado='habilitada' and not exists(select 1 from ed_privado.aliases_cidade
      where cidade_id=p_cidade and estado='canonico') then raise invalid_parameter_value; end if;
  update ed_privado.cidades set nome_exibicao=btrim(p_nome),estado=p_estado,
    revisao=revisao+1,atualizado_em=clock_timestamp() where id=p_cidade;
  return ed_privado.ca_auditar(autor,acao,'cidade',p_cidade,
    jsonb_build_object('nome',anterior.nome_exibicao,'estado',anterior.estado,'revisao',anterior.revisao),
    jsonb_build_object('nome',btrim(p_nome),'estado',p_estado,'revisao',p_revisao+1),null,p_requisicao,dados);
end
$$;
revoke all on function public.ed_ca_cidade_autor(),public.ed_ca_cidades(),
  public.ed_ca_editar_cidade(uuid,bigint,text,text,uuid),public.ed_servico_criar_cidade(uuid,integer,text,text,text,text,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.ed_ca_cidade_autor(),public.ed_ca_cidades(),
  public.ed_ca_editar_cidade(uuid,bigint,text,text,uuid) to authenticated;
grant execute on function public.ed_servico_criar_cidade(uuid,integer,text,text,text,text,uuid) to service_role;
commit;
