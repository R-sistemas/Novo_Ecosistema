-- Leituras administrativas da ED sobre a auditoria e a agregação existentes.
begin;
alter function public.ed_ca_metricas(date,date) set schema ed_privado;
revoke all on function ed_privado.ed_ca_metricas(date,date) from public,anon,authenticated,service_role;
create function public.ed_ca_metricas(p_inicio date,p_fim date)
returns table(dia date,evento text,cidade text,loja text,origem text,contador bigint)
language plpgsql stable security definer set search_path='' as $$
begin
  perform ed_privado.ca_autor('ed.metricas.ler');
  return query select m.* from ed_privado.ed_ca_metricas(p_inicio,p_fim) m;
end
$$;

create function public.ed_ca_trilha(p_pagina integer)
returns table(ocorrido_em timestamptz,autor uuid,acao text,entidade text,alvo text,
  antes jsonb,depois jsonb,motivo text)
language plpgsql stable security definer set search_path='' as $$
begin
  perform ed_privado.ca_autor('ed.auditoria.ler');
  if p_pagina is null or p_pagina not between 1 and 100000 then raise invalid_parameter_value; end if;
  return query select a.ocorrido_em,a.autor_id,a.acao,a.entidade,a.entidade_id,
    a.antes-'impressao',a.depois-'impressao',a.motivo
    from painel_privado.auditoria a where a.acao like 'ed.%'
    order by a.ocorrido_em desc,a.id desc offset (p_pagina-1)*25 limit 26;
end
$$;

revoke all on function public.ed_ca_trilha(integer),public.ed_ca_metricas(date,date) from public,anon,authenticated,service_role;
grant execute on function public.ed_ca_trilha(integer),public.ed_ca_metricas(date,date) to authenticated;
commit;
