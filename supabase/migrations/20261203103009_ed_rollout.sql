-- ED-M09: rollout por empresa ou cidade. Sem linhas iniciais e sem efeitos fora do piloto.
begin;

create table ed_privado.rollout (
  id bigint generated always as identity primary key,
  empresa_id uuid references public.empresas(id),
  cidade_id uuid references ed_privado.cidades(id),
  ed_ca boolean not null default false,
  ed_cg boolean not null default false,
  ed_agenda boolean not null default false,
  ed_publica boolean not null default false,
  ed_co_canonico boolean not null default false,
  ed_redirect_legado boolean not null default false,
  ed_pwa boolean not null default false,
  check ((empresa_id is null) <> (cidade_id is null)),
  unique(empresa_id),
  unique(cidade_id)
);
alter table ed_privado.rollout enable row level security;
revoke all on ed_privado.rollout from public,anon,authenticated,service_role;

create function ed_privado.travar_rollout()
returns trigger language plpgsql set search_path = '' as $$
declare
  alvo_empresa uuid := case when tg_op = 'DELETE' then old.empresa_id else new.empresa_id end;
  alvo_cidade uuid := case when tg_op = 'DELETE' then old.cidade_id else new.cidade_id end;
begin
  if tg_op='UPDATE' and (new.empresa_id,new.cidade_id) is distinct from (old.empresa_id,old.cidade_id) then
    raise exception using errcode='23514',message='Escopo de rollout é imutável';
  end if;
  if alvo_empresa is not null then
    perform 1 from public.empresas e where e.id=alvo_empresa for update;
  else
    perform 1 from public.empresas e join ed_privado.estabelecimentos v on v.empresa_id=e.id
      where v.cidade_id=alvo_cidade order by e.id for update of e;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end
$$;
create trigger ed_travar_rollout before insert or update or delete on ed_privado.rollout
  for each row execute function ed_privado.travar_rollout();
create trigger ed_invalidar_rollout after insert or update or delete on ed_privado.rollout
  for each row execute function ed_privado.invalidar_projecao();

create or replace function ed_privado.flag_ativa(p_empresa uuid,p_flag text)
returns boolean language sql stable set search_path = '' as $$
  select coalesce((
    select case p_flag when 'ed_ca' then r.ed_ca when 'ed_cg' then r.ed_cg
      when 'ed_agenda' then r.ed_agenda when 'ed_publica' then r.ed_publica
      when 'ed_co_canonico' then r.ed_co_canonico when 'ed_redirect_legado' then r.ed_redirect_legado
      when 'ed_pwa' then r.ed_pwa else false end
    from ed_privado.rollout r
    where r.empresa_id=p_empresa or r.cidade_id=(
      select cidade_id from ed_privado.estabelecimentos where empresa_id=p_empresa)
    order by (r.empresa_id is not null) desc limit 1
  ),false);
$$;

revoke all on all functions in schema ed_privado from public,anon,authenticated,service_role;
commit;
