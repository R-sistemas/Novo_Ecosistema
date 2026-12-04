-- ED-M08: agregação sem dados pessoais e atribuição privada, única por pedido.
begin;

create table ed_privado.metricas_diarias (
  dia_utc date not null,
  evento text not null check (evento in ('visita_cidade','clique_co')),
  cidade_id uuid not null references ed_privado.cidades(id),
  empresa_id uuid references public.empresas(id),
  origem text check (origem in ('vitrine','direto')),
  contador bigint not null default 1 check (contador > 0),
  check ((evento='visita_cidade' and empresa_id is null and origem is null)
    or (evento='clique_co' and empresa_id is not null and origem is not null)),
  unique nulls not distinct(dia_utc,evento,cidade_id,empresa_id,origem)
);

-- A FK composta impede atribuição de um pedido à empresa de outro tenant.
-- Não se altera nenhuma coluna nem o formato retornado pelas RPCs de pedido.
set local lock_timeout = '5s';
set local statement_timeout = '120s';
create unique index ed_pedido_empresa on public.pedidos_online(id,empresa_id);
create table ed_privado.origens_pedido (
  pedido_id uuid primary key,
  empresa_id uuid not null,
  cidade_id uuid references ed_privado.cidades(id),
  origem_descoberta text not null check (origem_descoberta in ('vitrine','direto')),
  atribuido_em timestamptz not null default clock_timestamp(),
  foreign key(pedido_id,empresa_id) references public.pedidos_online(id,empresa_id) on delete cascade,
  check ((origem_descoberta='vitrine') = (cidade_id is not null))
);

alter table ed_privado.metricas_diarias enable row level security;
alter table ed_privado.origens_pedido enable row level security;
revoke all on ed_privado.metricas_diarias,ed_privado.origens_pedido from public,anon,authenticated,service_role;

create function public.ed_servico_contar(p_alias text,p_evento text,p_caminho text,p_origem text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  cidade uuid;
  empresa uuid;
begin
  if p_evento = 'visita_cidade' and p_caminho is null and p_origem is null then
    select l.cidade_id into cidade from ed_privado.lojas_publicaveis l where l.alias=p_alias limit 1;
  elsif p_evento = 'clique_co' and p_origem in ('vitrine','direto') and p_caminho is not null then
    select l.cidade_id,l.empresa_id into cidade,empresa
      from ed_privado.lojas_publicaveis l where l.alias=p_alias and l.caminho=p_caminho;
  else
    raise exception using errcode='22023',message='Evento incompatível';
  end if;
  if cidade is null then return false; end if;
  insert into ed_privado.metricas_diarias(dia_utc,evento,cidade_id,empresa_id,origem)
    values((clock_timestamp() at time zone 'UTC')::date,p_evento,cidade,empresa,p_origem)
    on conflict(dia_utc,evento,cidade_id,empresa_id,origem)
    do update set contador=ed_privado.metricas_diarias.contador+1;
  return true;
end
$$;

-- O servidor consumidor deve comprovar a origem antes de chamar. Nenhuma
-- declaração do navegador, token de pedido ou URL íntegra é aceita aqui.
create function public.ed_servico_atribuir_pedido(p_pedido uuid,p_empresa uuid,p_origem text,p_alias text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  anterior ed_privado.origens_pedido;
  cidade uuid;
begin
  if p_origem is null or p_origem not in ('vitrine','direto')
    or (p_origem='vitrine') <> (p_alias is not null) then
    raise exception using errcode='22023',message='Origem incompatível';
  end if;
  perform 1 from public.empresas where id=p_empresa for share;
  if not ed_privado.flag_ativa(p_empresa,'ed_publica') then raise insufficient_privilege; end if;
  perform 1 from public.pedidos_online where id=p_pedido and empresa_id=p_empresa for update;
  if not found then raise exception using errcode='P0002',message='Pedido inexistente'; end if;
  select * into anterior from ed_privado.origens_pedido where pedido_id=p_pedido;
  if found then
    if anterior.origem_descoberta=p_origem and (p_origem='direto' or exists (
      select 1 from ed_privado.aliases_cidade a where a.alias=p_alias and a.cidade_id=anterior.cidade_id))
      then return; end if;
    raise exception using errcode='23505',message='Origem já registrada';
  end if;
  if p_origem='vitrine' then
    select cidade_id into cidade from ed_privado.lojas_publicaveis where empresa_id=p_empresa and alias=p_alias;
    if not found then raise exception using errcode='22023',message='Origem incompatível com a loja'; end if;
  end if;
  insert into ed_privado.origens_pedido(pedido_id,empresa_id,origem_descoberta,cidade_id)
    values(p_pedido,p_empresa,p_origem,cidade);
end
$$;

create function public.ed_ca_metricas(p_inicio date,p_fim date)
returns table(dia date,evento text,cidade text,loja text,origem text,contador bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform painel_privado.central_autor('ed.metricas.ler');
  if p_inicio is null or p_fim is null or not isfinite(p_inicio) or not isfinite(p_fim)
    or p_fim - p_inicio not between 0 and 30 then
    raise exception using errcode='22023',message='Período inválido';
  end if;
  return query select m.dia_utc,m.evento,c.nome_exibicao,e.nome,m.origem,m.contador
    from ed_privado.metricas_diarias m join ed_privado.cidades c on c.id=m.cidade_id
    left join public.empresas e on e.id=m.empresa_id
    where m.dia_utc between p_inicio and p_fim
    order by m.dia_utc,c.nome_exibicao,m.evento,e.nome,m.origem;
end
$$;
revoke all on function public.ed_servico_contar(text,text,text,text),
  public.ed_servico_atribuir_pedido(uuid,uuid,text,text),public.ed_ca_metricas(date,date)
  from public,anon,authenticated,service_role;
grant execute on function public.ed_servico_contar(text,text,text,text),
  public.ed_servico_atribuir_pedido(uuid,uuid,text,text) to service_role;
grant execute on function public.ed_ca_metricas(date,date) to authenticated;
commit;
