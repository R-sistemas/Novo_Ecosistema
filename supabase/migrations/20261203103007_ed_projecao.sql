-- ED-M07: projeção mínima, eligibility em tempo real e revisão por cidade.
begin;

create table ed_privado.revisoes_cidade (
  cidade_id uuid primary key references ed_privado.cidades(id),
  revisao bigint not null default 1 check (revisao > 0)
);
alter table ed_privado.revisoes_cidade enable row level security;
revoke all on ed_privado.revisoes_cidade from public,anon,authenticated,service_role;

create function ed_privado.avancar_cidade(p_cidade uuid)
returns void language sql set search_path = '' as $$
  insert into ed_privado.revisoes_cidade(cidade_id)
    select p_cidade where p_cidade is not null
  on conflict(cidade_id) do update set revisao=ed_privado.revisoes_cidade.revisao+1;
$$;

create function ed_privado.invalidar_projecao()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  depois jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  antes jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  cidade uuid;
begin
  if tg_table_name = 'cidades' then
    perform ed_privado.avancar_cidade(new.id);
  elsif coalesce(depois->>'cidade_id',antes->>'cidade_id') is not null then
    for cidade in select distinct valor::uuid from (values (depois->>'cidade_id'),(antes->>'cidade_id')) v(valor)
      where valor is not null order by 1
    loop
      perform ed_privado.avancar_cidade(cidade);
    end loop;
  else
    select cidade_id into cidade from ed_privado.estabelecimentos
      where empresa_id=(coalesce(depois,antes)->>'empresa_id')::uuid;
    perform ed_privado.avancar_cidade(cidade);
  end if;
  return null;
end
$$;

create trigger ed_revisao_cidade after insert or update of municipio_ibge,uf,nome_exibicao,estado on ed_privado.cidades
  for each row execute function ed_privado.invalidar_projecao();
create trigger ed_revisao_alias after insert or update on ed_privado.aliases_cidade
  for each row execute function ed_privado.invalidar_projecao();
create trigger ed_revisao_estabelecimento after insert or update or delete on ed_privado.estabelecimentos
  for each row execute function ed_privado.invalidar_projecao();
create trigger ed_revisao_publicacao after insert or update or delete on ed_privado.publicacoes
  for each row execute function ed_privado.invalidar_projecao();
create trigger ed_revisao_suspensao after insert or update or delete on painel_privado.central_suspensoes
  for each row execute function ed_privado.invalidar_projecao();
create trigger ed_revisao_licenca after insert or update or delete on painel_privado.central_licencas
  for each row execute function ed_privado.invalidar_projecao();
create trigger ed_revisao_agenda after insert or update or delete on ed_privado.agendas
  for each row execute function ed_privado.invalidar_projecao();

create view ed_privado.lojas_publicaveis as
  select e.empresa_id,e.cidade_id,a.alias,c.nome_exibicao cidade,c.uf,f.nome,f.segmento,
    f.logo_chave logo,f.foto_chave foto,
    '/' || concat_ws('/',e.setor_slug,e.slug_publico) caminho,
    r.revisao,
    case when not ed_privado.flag_ativa(e.empresa_id,'ed_agenda') then 'aberta'
      when ed_privado.agenda_efetiva(e.empresa_id,statement_timestamp())='aberta' then 'aberta'
      else 'fechada' end estado
  from ed_privado.estabelecimentos e
  join ed_privado.cidades c on c.id=e.cidade_id and c.estado='habilitada'
  join ed_privado.aliases_cidade a on a.cidade_id=c.id and a.estado='canonico'
  join ed_privado.revisoes_cidade r on r.cidade_id=c.id
  join ed_privado.publicacoes p on p.empresa_id=e.empresa_id and p.estado='publicada'
  join ed_privado.fichas_revisoes f on f.empresa_id=p.empresa_id and f.revisao=p.revisao_aprovada
    and f.estado='aprovada' and f.revisao_vinculo=e.revisao_vinculo
  where ed_privado.flag_ativa(e.empresa_id,'ed_publica')
    and not exists (select 1 from painel_privado.situacao_empresa(e.empresa_id)
      where efetivo in ('bloqueada_total','bloqueada_parcial'));
revoke all on ed_privado.lojas_publicaveis from public,anon,authenticated,service_role;

create function public.ed_servico_cidades()
returns table(alias text,cidade text,uf text,revisao bigint)
language sql stable security definer set search_path = '' as $$
  select distinct l.alias::text,l.cidade,l.uf,l.revisao from ed_privado.lojas_publicaveis l
  order by l.cidade,l.alias::text;
$$;

create function public.ed_servico_diretorio(p_alias text,p_limite int,p_caminho text default null)
returns table(alias text,cidade text,uf text,revisao bigint,caminho text,
  nome text,segmento text,logo text,foto text,estado text,compartilhar boolean)
language sql stable security definer set search_path = '' as $$
  select l.alias::text,l.cidade,l.uf,l.revisao,l.caminho,l.nome,l.segmento,l.logo,l.foto,l.estado,
    l.estado='aberta'
  from ed_privado.lojas_publicaveis l where l.alias=p_alias and (p_caminho is null or l.caminho=p_caminho)
  order by l.nome,l.caminho limit greatest(1,least(coalesce(p_limite,24),100));
$$;
revoke all on function public.ed_servico_cidades(),public.ed_servico_diretorio(text,int,text)
  from public,anon,authenticated,service_role;
grant execute on function public.ed_servico_cidades(),public.ed_servico_diretorio(text,int,text) to service_role;

commit;
