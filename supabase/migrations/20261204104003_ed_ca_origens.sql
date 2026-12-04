begin;
create or replace function public.ed_ca_metricas(p_inicio date,p_fim date)
returns table(dia date,evento text,cidade text,loja text,origem text,contador bigint)
language plpgsql stable security definer set search_path='' as $$
begin
  perform ed_privado.ca_autor('ed.metricas.ler');
  return query
    select * from (
      select m.* from ed_privado.ed_ca_metricas(p_inicio,p_fim) m
      union all
      select (o.atribuido_em at time zone 'UTC')::date,'pedido_atribuido',coalesce(c.nome_exibicao,'—'),
        e.nome,o.origem_descoberta,count(*)
      from ed_privado.origens_pedido o join public.empresas e on e.id=o.empresa_id
      left join ed_privado.estabelecimentos v on v.empresa_id=o.empresa_id
      left join ed_privado.cidades c on c.id=coalesce(o.cidade_id,v.cidade_id)
      where (o.atribuido_em at time zone 'UTC')::date between p_inicio and p_fim
      group by 1,2,3,4,5
    ) m order by m.dia,m.cidade,m.evento,m.loja,m.origem;
end
$$;
commit;
