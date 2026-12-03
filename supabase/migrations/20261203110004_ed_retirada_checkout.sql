-- Retirada explícita, endereço limitado ao checkout e guarda para o checkout remoto piloto.
begin;

create table ed_privado.retiradas_pedido (
  pedido_id uuid primary key,
  empresa_id uuid not null,
  endereco text not null,
  foreign key(pedido_id,empresa_id) references public.pedidos_online(id,empresa_id) on delete cascade
);
alter table ed_privado.retiradas_pedido enable row level security;
revoke all on ed_privado.retiradas_pedido from public,anon,authenticated,service_role;

alter function public.ver_cardapio(text) set schema ed_privado;
revoke all on function ed_privado.ver_cardapio(text) from public,anon,authenticated,service_role;
create function public.ver_cardapio(p_slug text)
returns jsonb language sql stable security definer set search_path='' as $$
  select ed_privado.ver_cardapio(p_slug) ||
    case when ed_privado.flag_ativa(e.id,'ed_cg') then jsonb_build_object('ed_checkout',
      jsonb_build_object('entrega',e.oferece_entrega,'retirada',
        coalesce(r.retirada_habilitada and r.validado_em is not null,false)))
      else '{}'::jsonb end
  from public.empresas e left join ed_privado.retirada r on r.empresa_id=e.id where e.cardapio_slug=p_slug
$$;

create function public.ed_checkout_retirada(p_slug text,p_pedido uuid default null)
returns text language sql stable security definer set search_path='' as $$
  select case when p_pedido is not null then rp.endereco
    when ed_privado.flag_ativa(e.id,'ed_cg') and r.retirada_habilitada and r.validado_em is not null
      and st.efetivo not in ('bloqueada_total','bloqueada_parcial')
      and (not ed_privado.flag_ativa(e.id,'ed_agenda')
        or ed_privado.agenda_efetiva(e.id,statement_timestamp())='aberta') then r.endereco_validado end
  from public.empresas e left join ed_privado.retirada r on r.empresa_id=e.id
    left join ed_privado.retiradas_pedido rp on rp.empresa_id=e.id and rp.pedido_id=p_pedido
    cross join lateral painel_privado.situacao_empresa(e.id) st
  where e.cardapio_slug=p_slug
$$;

create function public.ed_enviar_retirada(p_slug text,p_id uuid,p_cliente text,p_itens jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare empresa uuid; endereco text; existente boolean;
begin
  if p_id is null then raise invalid_parameter_value; end if;
  select e.id into empresa from public.empresas e where e.cardapio_slug=p_slug for share;
  if not found then raise no_data_found; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,841607));
  select exists(select 1 from public.pedidos_online p where p.id=p_id) into existente;
  if existente then
    if not exists(select 1 from ed_privado.retiradas_pedido p where p.pedido_id=p_id and p.empresa_id=empresa)
      then raise unique_violation; end if;
    return public.enviar_pedido(p_slug,p_id,p_cliente,null,p_itens);
  end if;
  endereco := public.ed_checkout_retirada(p_slug,null);
  if endereco is null then raise insufficient_privilege using message='Retirada indisponível'; end if;
  perform public.enviar_pedido(p_slug,p_id,p_cliente,null,p_itens);
  insert into ed_privado.retiradas_pedido values(p_id,empresa,endereco);
  return p_id;
end
$$;

-- O registro de entrega é gravado pela RPC existente depois do INSERT
-- inicial. Validar ao fechar a transação preserva os dois passos.
create function ed_privado.exigir_modalidade_checkout()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not ed_privado.flag_ativa(new.empresa_id,'ed_cg') then return new; end if;
  if exists(select 1 from ed_privado.retiradas_pedido r where r.pedido_id=new.id and r.empresa_id=new.empresa_id)
    or exists(select 1 from public.entregas_pedido d where d.pedido_id=new.id) then return new; end if;
  raise check_violation using message='Escolha uma modalidade de recebimento disponível';
end
$$;
create constraint trigger ed_modalidade_checkout_piloto
  after insert on public.pedidos_online deferrable initially deferred
  for each row when (new.mesa is null) execute function ed_privado.exigir_modalidade_checkout();

revoke all on function ed_privado.exigir_modalidade_checkout(),public.ed_checkout_retirada(text,uuid),
  public.ed_enviar_retirada(text,uuid,text,jsonb),public.ver_cardapio(text) from public,anon,authenticated,service_role;
grant execute on function public.ver_cardapio(text),public.ed_checkout_retirada(text,uuid),
  public.ed_enviar_retirada(text,uuid,text,jsonb) to anon,authenticated,service_role;
commit;
