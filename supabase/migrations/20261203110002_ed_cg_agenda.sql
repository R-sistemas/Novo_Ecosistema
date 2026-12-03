-- Agenda: autonomia do gestor e reaproveitamento das operações CA por escopo.
begin;
create function ed_privado.autor_agenda_ed(p_escopo text,p_empresa uuid)
returns uuid language sql stable set search_path='' as $$
  select case p_escopo when 'CA' then ed_privado.ca_autor('ed.agenda.intervir',p_empresa)
    when 'CG' then ed_privado.cg_autor(p_empresa,'ed_agenda') end
$$;

create function ed_privado.travar_agenda_ed(p_escopo text,p_empresa uuid,p_revisao bigint)
returns void language plpgsql set search_path='' as $$
declare atual bigint;
begin
  perform 1 from public.empresas where id=p_empresa for update;
  perform ed_privado.autor_agenda_ed(p_escopo,p_empresa);
  select revisao into atual from ed_privado.agendas where empresa_id=p_empresa for update;
  if not found then raise no_data_found using message='Configure a agenda-base primeiro'; end if;
  if atual is distinct from p_revisao then raise unique_violation using message='Agenda atualizada'; end if;
end
$$;

create function ed_privado.auditar_agenda_ed(p_escopo text,p_autor uuid,p_acao text,p_empresa uuid,
  p_antes jsonb,p_depois jsonb,p_motivo text,p_requisicao uuid,p_dados jsonb)
returns jsonb language plpgsql set search_path='' as $$
begin
  if p_escopo='CA' then return ed_privado.ca_auditar(p_autor,p_acao,'empresa',p_empresa,
    p_antes,p_depois,p_motivo,p_requisicao,p_dados); end if;
  insert into painel_privado.auditoria(autor_id,escopo,empresa_id,acao,entidade,entidade_id,antes,depois,motivo,requisicao_id)
    values(p_autor,'loja',p_empresa,p_acao,'empresa',p_empresa::text,p_antes,
      p_depois||jsonb_build_object('impressao',ed_privado.ca_impressao(p_dados)),p_motivo,p_requisicao);
  return p_depois;
end
$$;
create or replace function ed_privado.ed_salvar_agenda(p_empresa uuid,p_revisao bigint,p_fuso text,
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
    autor := ed_privado.cg_autor(p_empresa,'ed_agenda');
  end if;
  perform 1 from public.empresas where id=p_empresa for update;
  if not ed_privado.flag_ativa(p_empresa,case when p_central then 'ed_ca' else 'ed_agenda' end)
    then raise insufficient_privilege; end if;
  if not p_central then perform ed_privado.cg_autor(p_empresa,'ed_agenda'); end if;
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
create function ed_privado.ed_gravar_comando(p_escopo text,p_empresa uuid,p_revisao bigint,p_modo text,p_inicio timestamptz,
  p_fim timestamptz,p_motivo text,p_requisicao uuid)
returns jsonb language plpgsql set search_path='' as $$
declare
  autor uuid := ed_privado.autor_agenda_ed(p_escopo,p_empresa);
  acao constant text := case when p_escopo='CA' then 'ed.agenda.comando' else 'ed.cg.comando' end;
  dados jsonb := jsonb_build_array(p_empresa,p_revisao,p_modo,p_inicio,p_fim,btrim(p_motivo));
  retorno jsonb;
  anterior ed_privado.comandos_agenda;
  versao bigint;
begin
  if p_modo is null or p_modo not in ('AUTO','ABERTO','FECHADO') or p_motivo is null
    or length(btrim(p_motivo)) not between 1 and 240 then raise invalid_parameter_value; end if;
  retorno := ed_privado.ca_replay(autor,acao,p_requisicao,dados);
  if retorno is not null then return retorno; end if;
  perform ed_privado.travar_agenda_ed(p_escopo,p_empresa,p_revisao);
  if p_escopo='CG' and p_modo<>'AUTO' and p_inicio is null then p_inicio:=clock_timestamp(); end if;
  if p_modo <> 'AUTO' and (p_inicio is null or p_fim is null or not isfinite(p_inicio)
    or not isfinite(p_fim) or p_fim<=p_inicio or p_fim<=clock_timestamp())
    then raise invalid_parameter_value using message='Vigência inválida'; end if;
  select * into anterior from ed_privado.comandos_agenda where empresa_id=p_empresa and escopo=p_escopo;
  if p_modo='AUTO' then
    delete from ed_privado.comandos_agenda where empresa_id=p_empresa and escopo=p_escopo;
  else
    insert into ed_privado.comandos_agenda values(p_empresa,p_escopo,p_modo,tstzrange(p_inicio,p_fim,'[)'),autor,btrim(p_motivo))
      on conflict(empresa_id,escopo) do update set modo=excluded.modo,vigencia=excluded.vigencia,
        autor_id=excluded.autor_id,motivo=excluded.motivo;
  end if;
  select revisao into versao from ed_privado.agendas where empresa_id=p_empresa;
  return ed_privado.auditar_agenda_ed(p_escopo,autor,acao,p_empresa,
    jsonb_build_object('modo',coalesce(anterior.modo,'AUTO'),'inicio',lower(anterior.vigencia),'fim',upper(anterior.vigencia)),
    jsonb_build_object('modo',p_modo,'inicio',p_inicio,'fim',p_fim,'revisao',versao),btrim(p_motivo),p_requisicao,dados);
end
$$;

create function ed_privado.ed_gravar_excecao(p_escopo text,p_empresa uuid,p_revisao bigint,p_dia date,p_tipo text,p_turnos jsonb,
  p_motivo text,p_requisicao uuid)
returns jsonb language plpgsql set search_path='' as $$
declare
  autor uuid := ed_privado.autor_agenda_ed(p_escopo,p_empresa);
  acao constant text := case when p_escopo='CA' then 'ed.agenda.excecao' else 'ed.cg.excecao' end;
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
  perform ed_privado.travar_agenda_ed(p_escopo,p_empresa,p_revisao);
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
  return ed_privado.auditar_agenda_ed(p_escopo,autor,acao,p_empresa,jsonb_build_object('dia',p_dia,'tipo',anterior.tipo,'turnos',anterior.turnos),
    jsonb_build_object('dia',p_dia,'tipo',p_tipo,'turnos',p_turnos,'revisao',versao),btrim(p_motivo),p_requisicao,dados);
end
$$;
create or replace function public.ed_ca_comando(p_empresa uuid,p_revisao bigint,p_modo text,p_inicio timestamptz,p_fim timestamptz,p_motivo text,p_requisicao uuid)
returns jsonb language sql security definer set search_path='' as $$
  select ed_privado.ed_gravar_comando('CA',p_empresa,p_revisao,p_modo,p_inicio,p_fim,p_motivo,p_requisicao)
$$;

create or replace function public.ed_ca_excecao(p_empresa uuid,p_revisao bigint,p_dia date,p_tipo text,p_turnos jsonb,p_motivo text,p_requisicao uuid)
returns jsonb language sql security definer set search_path='' as $$
  select ed_privado.ed_gravar_excecao('CA',p_empresa,p_revisao,p_dia,p_tipo,p_turnos,p_motivo,p_requisicao)
$$;

create function public.ed_cg_comando(p_empresa uuid,p_revisao bigint,p_modo text,p_inicio timestamptz,p_fim timestamptz,p_motivo text,p_requisicao uuid)
returns jsonb language sql security definer set search_path='' as $$
  select ed_privado.ed_gravar_comando('CG',p_empresa,p_revisao,p_modo,p_inicio,p_fim,p_motivo,p_requisicao)
$$;

create function public.ed_cg_excecao(p_empresa uuid,p_revisao bigint,p_dia date,p_tipo text,p_turnos jsonb,p_motivo text,p_requisicao uuid)
returns jsonb language sql security definer set search_path='' as $$
  select ed_privado.ed_gravar_excecao('CG',p_empresa,p_revisao,p_dia,p_tipo,p_turnos,p_motivo,p_requisicao)
$$;

create function public.ed_cg_agenda(p_empresa uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare saida jsonb;
begin
  perform ed_privado.cg_autor(p_empresa,'ed_agenda',false);
  select jsonb_build_object('revisao',coalesce(a.revisao,0),'fuso',a.fuso,'mensagem',a.mensagem_fechamento,
    'efetivo',ed_privado.agenda_efetiva(p_empresa,statement_timestamp()),
    'turnos',coalesce((select jsonb_agg(to_jsonb(t)-'empresa_id' order by dia_iso,ordem)
      from ed_privado.turnos t where t.empresa_id=e.id),'[]'::jsonb),
    'comandos',coalesce((select jsonb_object_agg(escopo,jsonb_build_object('modo',modo,
        'inicio',lower(vigencia),'fim',upper(vigencia),'vigente',vigencia @> statement_timestamp()))
      from ed_privado.comandos_agenda where empresa_id=e.id),'{}'::jsonb),
    'excecoes',coalesce((select jsonb_agg(x.dados order by x.dia) from (
      select d.data_local dia,jsonb_build_object('dia',d.data_local,'tipo',d.tipo,'motivo',d.motivo,
        'turnos',(select coalesce(jsonb_agg(jsonb_build_object('inicio',lower(t),'fim',upper(t)) order by lower(t)),'[]'::jsonb)
          from unnest(d.turnos) t)) dados from ed_privado.excecoes_agenda d where d.empresa_id=e.id
          and d.data_local >= (statement_timestamp() at time zone coalesce(a.fuso,'UTC'))::date-1
          order by d.data_local limit 60) x),'[]'::jsonb)) into saida
    from public.empresas e left join ed_privado.agendas a on a.empresa_id=e.id where e.id=p_empresa;
  return saida;
end
$$;

revoke all on function ed_privado.autor_agenda_ed(text,uuid),ed_privado.travar_agenda_ed(text,uuid,bigint),
  ed_privado.auditar_agenda_ed(text,uuid,text,uuid,jsonb,jsonb,text,uuid,jsonb),
  ed_privado.ed_gravar_comando(text,uuid,bigint,text,timestamptz,timestamptz,text,uuid),
  ed_privado.ed_gravar_excecao(text,uuid,bigint,date,text,jsonb,text,uuid),
  public.ed_cg_agenda(uuid),public.ed_cg_comando(uuid,bigint,text,timestamptz,timestamptz,text,uuid),
  public.ed_cg_excecao(uuid,bigint,date,text,jsonb,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.ed_cg_agenda(uuid),public.ed_cg_comando(uuid,bigint,text,timestamptz,timestamptz,text,uuid),
  public.ed_cg_excecao(uuid,bigint,date,text,jsonb,text,uuid) to authenticated;
commit;
