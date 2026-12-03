-- ED-M05: agenda, calendário e cálculo único de disponibilidade.
begin;

create table ed_privado.agendas (
  empresa_id uuid primary key references public.empresas(id),
  fuso text not null,
  mensagem_fechamento text check (char_length(mensagem_fechamento) <= 240),
  revisao bigint not null default 1 check (revisao > 0),
  autor_id uuid not null references auth.users(id),
  atualizado_em timestamptz not null default clock_timestamp()
);

create function ed_privado.validar_agenda()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.fuso)
    or (new.fuso <> 'UTC' and new.fuso !~ '^[A-Za-z_]+/[A-Za-z0-9_+/-]+$')
    or new.fuso like 'posix/%' or new.fuso like 'right/%' then
    raise exception using errcode = '22023', message = 'Fuso IANA inválido';
  end if;
  if tg_op = 'UPDATE' then
    if new.empresa_id <> old.empresa_id or new.revisao <> old.revisao + 1 then
      raise exception using errcode = '23505', message = 'Revisão de agenda inválida';
    end if;
    new.atualizado_em := clock_timestamp();
  end if;
  return new;
end
$$;
create trigger validar_agenda before insert or update on ed_privado.agendas
  for each row execute function ed_privado.validar_agenda();

create table ed_privado.turnos (
  empresa_id uuid not null references ed_privado.agendas(empresa_id),
  dia_iso smallint not null check (dia_iso between 1 and 7),
  ordem smallint not null check (ordem between 1 and 2),
  inicio smallint not null check (inicio between 0 and 1439),
  fim smallint not null check (fim between 1 and 2879 and fim > inicio and fim <= inicio + 1440),
  primary key(empresa_id,dia_iso,ordem)
);

create table ed_privado.excecoes_agenda (
  empresa_id uuid not null references ed_privado.agendas(empresa_id),
  data_local date not null,
  tipo text not null check (tipo in ('fechada','turnos_especiais')),
  turnos int4range[] not null default '{}',
  autor_id uuid not null references auth.users(id),
  motivo text not null check (char_length(btrim(motivo)) between 1 and 240),
  primary key(empresa_id,data_local),
  check ((tipo = 'fechada' and cardinality(turnos) = 0)
    or (tipo = 'turnos_especiais' and cardinality(turnos) between 1 and 2 and array_ndims(turnos) = 1))
);

create table ed_privado.comandos_agenda (
  empresa_id uuid not null references ed_privado.agendas(empresa_id),
  escopo text not null check (escopo in ('CA','CG')),
  modo text not null check (modo in ('AUTO','ABERTO','FECHADO')),
  vigencia tstzrange not null check (not isempty(vigencia) and lower_inc(vigencia)
    and not upper_inc(vigencia) and not lower_inf(vigencia) and not upper_inf(vigencia)
    and isfinite(lower(vigencia)) and isfinite(upper(vigencia))),
  autor_id uuid not null references auth.users(id),
  motivo text not null check (char_length(btrim(motivo)) between 1 and 240),
  primary key (empresa_id,escopo)
);

create function ed_privado.versao_agenda()
returns trigger language plpgsql set search_path = '' as $$
declare empresa uuid := case when tg_op = 'DELETE' then old.empresa_id else new.empresa_id end;
begin
  if tg_op = 'UPDATE' and new.empresa_id <> old.empresa_id then
    raise exception using errcode = '23514', message = 'Empresa da agenda é imutável';
  end if;
  perform 1 from public.empresas where id = empresa for update;
  update ed_privado.agendas set revisao = revisao + 1 where empresa_id = empresa;
  if tg_op = 'DELETE' then return old; end if;
  if tg_table_name = 'turnos' then
    if exists (
      select 1 from ed_privado.turnos t cross join (values(-10080),(0),(10080)) as week(desloc)
      where t.empresa_id = empresa
        and (tg_op <> 'UPDATE' or (t.dia_iso,t.ordem) <> (old.dia_iso,old.ordem))
        and int4range((t.dia_iso-1)*1440+t.inicio+week.desloc,(t.dia_iso-1)*1440+t.fim+week.desloc)
          && int4range((new.dia_iso-1)*1440+new.inicio,(new.dia_iso-1)*1440+new.fim)
    ) then raise exception using errcode = '23514', message = 'Turnos sobrepostos'; end if;
  elsif tg_table_name = 'excecoes_agenda' then
    if exists (select 1 from unnest(new.turnos) t where t is null or isempty(t)
        or lower_inf(t) or upper_inf(t) or lower(t) not between 0 and 1439
        or upper(t) > lower(t) + 1440)
      or (select count(*) from unnest(new.turnos) with ordinality t(r,i)
          join unnest(new.turnos) with ordinality u(r,i) on t.i < u.i and t.r && u.r) > 0 then
      raise exception using errcode = '23514', message = 'Turnos especiais inválidos';
    end if;
  end if;
  return new;
end
$$;
create trigger ed_turnos_versao before insert or update or delete on ed_privado.turnos
  for each row execute function ed_privado.versao_agenda();
create trigger ed_excecoes_versao before insert or update or delete on ed_privado.excecoes_agenda
  for each row execute function ed_privado.versao_agenda();
create trigger ed_comandos_versao before insert or update or delete on ed_privado.comandos_agenda
  for each row execute function ed_privado.versao_agenda();

create function ed_privado.agenda_efetiva(p_empresa uuid,p_instante timestamptz)
returns text language plpgsql stable set search_path = '' as $$
declare
  local_em timestamp;
  minuto int;
  dia int;
  modo_atual text;
  especiais int4range[];
begin
  select p_instante at time zone a.fuso into local_em
    from ed_privado.agendas a where a.empresa_id = p_empresa;
  if local_em is null then return 'indisponivel'; end if;
  select modo into modo_atual from ed_privado.comandos_agenda
    where empresa_id = p_empresa and modo <> 'AUTO' and vigencia @> p_instante
    order by escopo limit 1;
  if modo_atual = 'ABERTO' then return 'aberta'; end if;
  if modo_atual = 'FECHADO' then return 'pausa'; end if;
  minuto := extract(hour from local_em)::int * 60 + extract(minute from local_em)::int;
  dia := extract(isodow from local_em)::int;
  select turnos into especiais from ed_privado.excecoes_agenda
    where empresa_id = p_empresa and data_local = local_em::date;
  if found then
    if exists (select 1 from unnest(especiais) r where r @> minuto) then return 'aberta'; end if;
    return 'fora_do_horario';
  end if;
  if exists (select 1 from ed_privado.turnos where empresa_id = p_empresa and dia_iso = dia
      and minuto >= inicio and minuto < fim) then return 'aberta'; end if;
  select turnos into especiais from ed_privado.excecoes_agenda
    where empresa_id = p_empresa and data_local = local_em::date - 1;
  if found then
    if exists (select 1 from unnest(especiais) r where r @> (minuto + 1440)) then return 'aberta'; end if;
  elsif exists (select 1 from ed_privado.turnos where empresa_id = p_empresa
    and dia_iso = (dia + 5) % 7 + 1 and minuto + 1440 < fim) then return 'aberta'; end if;
  return 'fora_do_horario';
end
$$;

alter table ed_privado.agendas enable row level security;
alter table ed_privado.turnos enable row level security;
alter table ed_privado.excecoes_agenda enable row level security;
alter table ed_privado.comandos_agenda enable row level security;
revoke all on ed_privado.agendas,ed_privado.turnos,ed_privado.excecoes_agenda,ed_privado.comandos_agenda
  from public,anon,authenticated,service_role;
-- Contrato da escrita da agenda-base. A revisão é confirmada sob a mesma trava da admissão.
create function public.ed_salvar_agenda(p_empresa uuid,p_revisao bigint,p_fuso text,
  p_mensagem text,p_turnos jsonb,p_central boolean,p_requisicao uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  autor uuid;
  anterior bigint;
  resultado bigint;
  evento painel_privado.auditoria;
  impressao text;
begin
  if p_revisao is null or p_revisao < 0 or p_central is null or p_requisicao is null
    or jsonb_typeof(p_turnos) is distinct from 'array' then
    raise exception using errcode='22023',message='Agenda inválida';
  end if;
  if jsonb_array_length(p_turnos)>14 then
    raise exception using errcode='22023',message='Agenda inválida';
  end if;
  if p_central then
    autor := painel_privado.central_autor('ed.agenda.editar');
  else
    if p_empresa is null then raise insufficient_privilege; end if;
    perform public.painel_contexto_operacional(p_empresa);
    autor := auth.uid();
  end if;
  perform 1 from public.empresas where id=p_empresa for update;
  if not ed_privado.flag_ativa(p_empresa,case when p_central then 'ed_ca' else 'ed_cg' end)
    then raise insufficient_privilege; end if;
  impressao := encode(sha256(convert_to(jsonb_build_array(p_revisao,p_fuso,p_mensagem,p_turnos)::text,'UTF8')),'hex');
  select * into evento from painel_privado.auditoria where acao='ed.agenda.salvar' and requisicao_id=p_requisicao;
  if found then
    if evento.autor_id=autor and evento.entidade_id=p_empresa::text
      and evento.depois->>'impressao'=impressao then return (evento.depois->>'revisao')::bigint; end if;
    raise exception using errcode='23505',message='Requisição já utilizada';
  end if;
  select revisao into anterior from ed_privado.agendas where empresa_id=p_empresa;
  if coalesce(anterior,0)<>p_revisao then
    raise exception using errcode='23505',message='Agenda atualizada em outra sessão';
  end if;
  insert into ed_privado.agendas(empresa_id,fuso,mensagem_fechamento,autor_id)
    values(p_empresa,p_fuso,p_mensagem,autor)
    on conflict(empresa_id) do update set fuso=excluded.fuso,mensagem_fechamento=excluded.mensagem_fechamento,
      autor_id=excluded.autor_id,revisao=ed_privado.agendas.revisao+1;
  delete from ed_privado.turnos where empresa_id=p_empresa;
  insert into ed_privado.turnos
    select p_empresa,t.dia_iso,t.ordem,t.inicio,t.fim
    from jsonb_to_recordset(p_turnos) t(dia_iso smallint,ordem smallint,inicio smallint,fim smallint);
  select revisao into resultado from ed_privado.agendas where empresa_id=p_empresa;
  insert into painel_privado.auditoria(autor_id,escopo,empresa_id,acao,entidade,entidade_id,antes,depois,requisicao_id)
    values(autor,case when p_central then 'plataforma' else 'loja' end,
      case when p_central then null else p_empresa end,'ed.agenda.salvar','empresa',p_empresa::text,
      jsonb_build_object('revisao',p_revisao),jsonb_build_object('revisao',resultado,'impressao',impressao),p_requisicao);
  return resultado;
end
$$;
revoke all on function public.ed_salvar_agenda(uuid,bigint,text,text,jsonb,boolean,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.ed_salvar_agenda(uuid,bigint,text,text,jsonb,boolean,uuid) to authenticated;

commit;
