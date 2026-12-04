begin;
create table ed_privado.quota_publica (
  chave text not null,
  classe text not null,
  janela timestamptz not null,
  usos int not null,
  primary key(chave,classe)
);
create index quota_publica_janela on ed_privado.quota_publica(janela);
alter table ed_privado.quota_publica enable row level security;
revoke all on ed_privado.quota_publica from public,anon,authenticated,service_role;
create function public.ed_servico_limitar_publico(p_chave text,p_classe text)
returns boolean language plpgsql security definer set search_path='' as $$
declare janela_nova timestamptz:=date_trunc('minute',clock_timestamp());
  teto int:=case p_classe when 'pagina' then 60 when 'midia' then 240 end;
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
