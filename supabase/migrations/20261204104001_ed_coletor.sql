begin;
alter table ed_privado.metricas_diarias drop constraint metricas_diarias_evento_check;
alter table ed_privado.metricas_diarias drop constraint metricas_diarias_check;
alter table ed_privado.metricas_diarias
  add constraint ed_evento_check check (evento in ('visita_cidade','escolha_cidade','troca_cidade','clique_co')),
  add constraint ed_evento_dimensoes check (
    (evento in ('visita_cidade','escolha_cidade','troca_cidade') and empresa_id is null and origem is null)
    or (evento='clique_co' and empresa_id is not null and origem is not null)
  );

create or replace function public.ed_servico_contar(p_alias text,p_evento text,p_caminho text,p_origem text)
returns boolean language plpgsql security definer set search_path='' as $$
declare cidade uuid; empresa uuid;
begin
  if p_evento in ('visita_cidade','escolha_cidade','troca_cidade') and p_caminho is null and p_origem is null then
    select c.id into cidade from ed_privado.diretorio_4a d
      join ed_privado.aliases_cidade a on a.alias=d.alias join ed_privado.cidades c on c.id=a.cidade_id
      where d.alias=p_alias limit 1;
  elsif p_evento='clique_co' and p_origem in ('vitrine','direto') and p_caminho is not null then
    select a.cidade_id,d.empresa_id into cidade,empresa from ed_privado.diretorio_4a d
      join ed_privado.aliases_cidade a on a.alias=d.alias where d.alias=p_alias and d.caminho=p_caminho;
  else raise invalid_parameter_value;
  end if;
  if cidade is null then return false; end if;
  insert into ed_privado.metricas_diarias(dia_utc,evento,cidade_id,empresa_id,origem)
    values((clock_timestamp() at time zone 'UTC')::date,p_evento,cidade,empresa,p_origem)
    on conflict(dia_utc,evento,cidade_id,empresa_id,origem)
    do update set contador=ed_privado.metricas_diarias.contador+1;
  return true;
end
$$;
create or replace function public.ed_servico_limitar_publico(p_chave text,p_classe text)
returns boolean language plpgsql security definer set search_path='' as $$
declare janela_nova timestamptz:=date_trunc('minute',clock_timestamp());
  teto int:=case p_classe when 'pagina' then 60 when 'midia' then 240 when 'evento' then 30 when 'origem' then 12 end;
  permitido boolean;
begin
  if teto is null or p_chave is null or p_chave collate "C" !~ '^[0-9a-f]{64}$' then raise invalid_parameter_value; end if;
  delete from ed_privado.quota_publica where ctid in (
    select ctid from ed_privado.quota_publica where janela<janela_nova-interval '15 minutes'
    order by janela for update skip locked limit 32
  );
  insert into ed_privado.quota_publica as q values(p_chave,p_classe,janela_nova,1)
  on conflict(chave,classe) do update
    set janela=greatest(q.janela,janela_nova),usos=case when q.janela<janela_nova then 1 else q.usos+1 end
    where q.janela<janela_nova or q.usos<teto
  returning true into permitido;
  return coalesce(permitido,false);
end
$$;
revoke all on function public.ed_servico_limitar_publico(text,text) from public,anon,authenticated,service_role;
grant execute on function public.ed_servico_limitar_publico(text,text) to service_role;
commit;
