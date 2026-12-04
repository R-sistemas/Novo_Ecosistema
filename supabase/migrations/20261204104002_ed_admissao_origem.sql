begin;
alter table ed_privado.rollout add column ed_metricas_legado boolean not null default false;
create table ed_privado.reservas_origem (
  pedido_id uuid primary key,
  empresa_id uuid not null references public.empresas(id),
  alias text,
  expira_em timestamptz not null default (clock_timestamp()+interval '15 minutes')
);
create index ed_reservas_origem_expiracao on ed_privado.reservas_origem(expira_em);
alter table ed_privado.reservas_origem enable row level security;
revoke all on ed_privado.reservas_origem from public,anon,authenticated,service_role;

create function ed_privado.co_atribuivel(p_slug text,p_alias text,p_caminho text)
returns uuid language sql stable set search_path='' as $$
  select d.empresa_id from ed_privado.diretorio_4a d
  where d.slug_co=p_slug and d.estado='aberta'
    and ((p_alias is null and p_caminho is null) or (d.alias=p_alias and d.caminho=p_caminho))
    and ed_privado.flag_ativa(d.empresa_id,'ed_co_canonico')
$$;

create function ed_privado.co_legado_atribuivel(p_empresa uuid)
returns boolean language sql stable set search_path='' as $$
  select coalesce((
    select r.ed_metricas_legado from ed_privado.estabelecimentos v
    join ed_privado.rollout r on r.empresa_id=v.empresa_id or r.cidade_id=v.cidade_id
    where v.empresa_id=p_empresa
    order by (r.empresa_id is not null) desc limit 1
  ),false)
$$;

create function public.ed_servico_reservar_origem(p_pedido uuid,p_slug text,p_alias text,p_caminho text,p_vitrine boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare empresa uuid; origem_alias text;
begin
  if p_pedido is null or p_vitrine is null or (p_vitrine and p_alias is null) then return false; end if;
  empresa := ed_privado.co_atribuivel(p_slug,p_alias,p_caminho);
  if empresa is null or (p_alias is null and not ed_privado.co_legado_atribuivel(empresa)) then return false; end if;
  if p_vitrine then origem_alias := p_alias; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_pedido::text,40944));
  if exists(select 1 from public.pedidos_online where id=p_pedido) then return false; end if;
  delete from ed_privado.reservas_origem where ctid in (
    select ctid from ed_privado.reservas_origem where expira_em <= clock_timestamp() limit 32 for update skip locked
  );
  insert into ed_privado.reservas_origem(pedido_id,empresa_id,alias) values(p_pedido,empresa,origem_alias)
    on conflict(pedido_id) do nothing;
  return exists(select 1 from ed_privado.reservas_origem r where r.pedido_id=p_pedido and r.empresa_id=empresa
    and r.alias is not distinct from origem_alias and r.expira_em>clock_timestamp());
end
$$;

create function ed_privado.ed_atribuir_na_admissao()
returns trigger language plpgsql security definer set search_path='' as $$
declare reserva ed_privado.reservas_origem;
begin
  if not ed_privado.flag_ativa(new.empresa_id,'ed_co_canonico') then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.id::text,40944));
  delete from ed_privado.reservas_origem where pedido_id=new.id and empresa_id=new.empresa_id returning * into reserva;
  if not found then return new; end if;
  -- A mudança de rollout usa a mesma linha da empresa com FOR UPDATE.
  perform 1 from public.empresas where id=new.empresa_id for share;
  if reserva.expira_em<=clock_timestamp()
    or not ed_privado.flag_ativa(new.empresa_id,'ed_co_canonico') then return new; end if;
  perform public.ed_servico_atribuir_pedido(new.id,new.empresa_id,
    case when reserva.alias is null then 'direto' else 'vitrine' end,reserva.alias);
  return new;
exception when insufficient_privilege or invalid_parameter_value or unique_violation or no_data_found then return new;
end
$$;
create trigger ed_origem_na_admissao after insert on public.pedidos_online
  for each row execute function ed_privado.ed_atribuir_na_admissao();

-- A capacidade no CO legado só aparece nas lojas admitidas no piloto.
create or replace function public.ver_cardapio(p_slug text)
returns jsonb language sql stable security definer set search_path='' as $$
  select ed_privado.ver_cardapio(p_slug) ||
    case when ed_privado.flag_ativa(e.id,'ed_cg') then jsonb_build_object('ed_checkout',
      jsonb_build_object('entrega',e.oferece_entrega,'retirada',
        coalesce(r.retirada_habilitada and r.validado_em is not null,false)))
      else '{}'::jsonb end ||
    case when ed_privado.co_legado_atribuivel(e.id) then
      case when ed_privado.co_atribuivel(p_slug,null,null) is not null then '{"ed_atribuicao":true}'::jsonb
        else '{}'::jsonb end
      else '{}'::jsonb end
  from public.empresas e left join ed_privado.retirada r on r.empresa_id=e.id where e.cardapio_slug=p_slug
$$;
revoke all on function ed_privado.co_legado_atribuivel(uuid),ed_privado.co_atribuivel(text,text,text),ed_privado.ed_atribuir_na_admissao(),
  public.ed_servico_reservar_origem(uuid,text,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.ed_servico_reservar_origem(uuid,text,text,text,boolean) to service_role;
commit;
