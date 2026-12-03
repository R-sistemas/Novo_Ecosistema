-- ED-M06: guarda comum para pedidos novos, dormente até o rollout.
begin;

create function ed_privado.proteger_admissao()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  estado text;
begin
  if not ed_privado.flag_ativa(new.empresa_id,'ed_agenda') then return new; end if;
  perform 1 from public.empresas where id = new.empresa_id for share;
  -- O mesmo identificador espera a primeira admissão. A RPC original
  -- continua responsável por aceitar somente replay de mesma empresa e corpo.
  perform pg_advisory_xact_lock(hashtextextended(new.id::text, 841607));
  if exists (select 1 from public.pedidos_online where id = new.id and empresa_id = new.empresa_id)
    or not ed_privado.flag_ativa(new.empresa_id,'ed_agenda') then return new; end if;
  perform 1 from ed_privado.agendas where empresa_id=new.empresa_id for share;
  -- A guarda de licença existente também permanece ativa para pedidos novos.
  if exists (select 1 from painel_privado.situacao_empresa(new.empresa_id)
       where efetivo in ('bloqueada_parcial','bloqueada_total')) then
    raise exception using errcode='P0751', message='indisponivel';
  end if;
  estado := ed_privado.agenda_efetiva(new.empresa_id,clock_timestamp());
  if estado <> 'aberta' then
    raise exception using errcode='P0001', message=estado;
  end if;
  return new;
end
$$;

create trigger ed_proteger_admissao before insert on public.pedidos_online
  for each row execute function ed_privado.proteger_admissao();

commit;
