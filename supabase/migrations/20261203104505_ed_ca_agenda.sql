-- Intervenção CA preserva o cálculo e a agenda-base da Fase 1.
begin;

-- O caminho CG conserva a assinatura e a verificação existentes.
alter function public.ed_salvar_agenda(uuid,bigint,text,text,jsonb,boolean,uuid) set schema ed_privado;
revoke all on function ed_privado.ed_salvar_agenda(uuid,bigint,text,text,jsonb,boolean,uuid)
  from public,anon,authenticated,service_role;
create function public.ed_salvar_agenda(p_empresa uuid,p_revisao bigint,p_fuso text,p_mensagem text,
  p_turnos jsonb,p_central boolean,p_requisicao uuid)
returns bigint language plpgsql security definer set search_path='' as $$
begin
  if p_central then perform ed_privado.ca_autor('ed.agenda.intervir',p_empresa); end if;
  return ed_privado.ed_salvar_agenda(p_empresa,p_revisao,p_fuso,p_mensagem,p_turnos,p_central,p_requisicao);
end
$$;

create function ed_privado.ca_agenda_travada(p_empresa uuid,p_revisao bigint)
returns void language plpgsql set search_path='' as $$
declare atual bigint;
begin
  perform 1 from public.empresas where id=p_empresa for update;
  perform ed_privado.ca_autor('ed.agenda.intervir',p_empresa);
  select revisao into atual from ed_privado.agendas where empresa_id=p_empresa for update;
  if not found then raise no_data_found using message='Configure a agenda-base primeiro'; end if;
  if atual is distinct from p_revisao then raise unique_violation using message='Agenda atualizada'; end if;
end
$$;

create function public.ed_ca_comando(p_empresa uuid,p_revisao bigint,p_modo text,p_inicio timestamptz,
  p_fim timestamptz,p_motivo text,p_requisicao uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  autor uuid := ed_privado.ca_autor('ed.agenda.intervir',p_empresa);
  acao constant text := 'ed.agenda.comando';
  dados jsonb := jsonb_build_array(p_empresa,p_revisao,p_modo,p_inicio,p_fim,btrim(p_motivo));
  retorno jsonb;
  anterior ed_privado.comandos_agenda;
  versao bigint;
begin
  if p_modo is null or p_modo not in ('AUTO','ABERTO','FECHADO') or p_motivo is null
    or length(btrim(p_motivo)) not between 1 and 240 then raise invalid_parameter_value; end if;
  retorno := ed_privado.ca_replay(autor,acao,p_requisicao,dados);
  if retorno is not null then return retorno; end if;
  perform ed_privado.ca_agenda_travada(p_empresa,p_revisao);
  if p_modo <> 'AUTO' and (p_inicio is null or p_fim is null or not isfinite(p_inicio)
    or not isfinite(p_fim) or p_fim<=p_inicio or p_fim<=clock_timestamp())
    then raise invalid_parameter_value using message='Vigência inválida'; end if;
  select * into anterior from ed_privado.comandos_agenda where empresa_id=p_empresa and escopo='CA';
  if p_modo='AUTO' then
    delete from ed_privado.comandos_agenda where empresa_id=p_empresa and escopo='CA';
  else
    insert into ed_privado.comandos_agenda values(p_empresa,'CA',p_modo,tstzrange(p_inicio,p_fim,'[)'),autor,btrim(p_motivo))
      on conflict(empresa_id,escopo) do update set modo=excluded.modo,vigencia=excluded.vigencia,
        autor_id=excluded.autor_id,motivo=excluded.motivo;
  end if;
  select revisao into versao from ed_privado.agendas where empresa_id=p_empresa;
  return ed_privado.ca_auditar(autor,acao,'empresa',p_empresa,
    jsonb_build_object('modo',coalesce(anterior.modo,'AUTO'),'inicio',lower(anterior.vigencia),'fim',upper(anterior.vigencia)),
    jsonb_build_object('modo',p_modo,'inicio',p_inicio,'fim',p_fim,'revisao',versao),btrim(p_motivo),p_requisicao,dados);
end
$$;

create function public.ed_ca_excecao(p_empresa uuid,p_revisao bigint,p_dia date,p_tipo text,p_turnos jsonb,
  p_motivo text,p_requisicao uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  autor uuid := ed_privado.ca_autor('ed.agenda.intervir',p_empresa);
  acao constant text := 'ed.agenda.excecao';
  dados jsonb := jsonb_build_array(p_empresa,p_revisao,p_dia,p_tipo,p_turnos,btrim(p_motivo));
  retorno jsonb;
  anterior ed_privado.excecoes_agenda;
  janelas int4range[];
  versao bigint;
begin
  if p_dia is null or not isfinite(p_dia) or p_tipo is null
    or p_tipo not in ('fechada','turnos_especiais','remover') or p_motivo is null
    or length(btrim(p_motivo)) not between 1 and 240 or jsonb_typeof(p_turnos) is distinct from 'array'
    then raise invalid_parameter_value; end if;
  if jsonb_array_length(p_turnos)>2 or exists (
    select 1 from jsonb_to_recordset(p_turnos) t(inicio integer,fim integer)
    where t.inicio is null or t.fim is null or t.inicio not between 0 and 1439
      or t.fim<=t.inicio or t.fim>t.inicio+1440
  ) then raise invalid_parameter_value; end if;
  retorno := ed_privado.ca_replay(autor,acao,p_requisicao,dados);
  if retorno is not null then return retorno; end if;
  perform ed_privado.ca_agenda_travada(p_empresa,p_revisao);
  select * into anterior from ed_privado.excecoes_agenda where empresa_id=p_empresa and data_local=p_dia;
  if p_tipo='remover' then
    delete from ed_privado.excecoes_agenda where empresa_id=p_empresa and data_local=p_dia;
  else
    select coalesce(array_agg(int4range(t.inicio,t.fim,'[)') order by t.inicio),'{}') into janelas
      from jsonb_to_recordset(p_turnos) t(inicio int,fim int);
    insert into ed_privado.excecoes_agenda(empresa_id,data_local,tipo,turnos,autor_id,motivo)
      values(p_empresa,p_dia,p_tipo,janelas,autor,btrim(p_motivo))
      on conflict(empresa_id,data_local) do update set tipo=excluded.tipo,turnos=excluded.turnos,
        autor_id=excluded.autor_id,motivo=excluded.motivo;
  end if;
  select revisao into versao from ed_privado.agendas where empresa_id=p_empresa;
  return ed_privado.ca_auditar(autor,acao,'empresa',p_empresa,jsonb_build_object('dia',p_dia,'tipo',anterior.tipo,'turnos',anterior.turnos),
    jsonb_build_object('dia',p_dia,'tipo',p_tipo,'turnos',p_turnos,'revisao',versao),btrim(p_motivo),p_requisicao,dados);
end
$$;
revoke all on function ed_privado.ca_agenda_travada(uuid,bigint) from public,anon,authenticated,service_role;
revoke all on function public.ed_salvar_agenda(uuid,bigint,text,text,jsonb,boolean,uuid),
  public.ed_ca_comando(uuid,bigint,text,timestamptz,timestamptz,text,uuid),
  public.ed_ca_excecao(uuid,bigint,date,text,jsonb,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.ed_salvar_agenda(uuid,bigint,text,text,jsonb,boolean,uuid),
  public.ed_ca_comando(uuid,bigint,text,timestamptz,timestamptz,text,uuid),
  public.ed_ca_excecao(uuid,bigint,date,text,jsonb,text,uuid) to authenticated;
commit;
