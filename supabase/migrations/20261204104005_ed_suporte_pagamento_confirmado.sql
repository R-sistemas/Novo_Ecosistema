-- Somente o contato aprovado na revisão da loja do pedido confirmado.
begin;
create or replace function public.ed_co_suporte_pedido(p_alias text,p_caminho text,p_pedido uuid)
returns text language sql stable security definer set search_path='' as $$
  select f.whatsapp_comercial
  from ed_privado.co_contexto(p_alias,p_caminho) l
  join public.pedidos_online p on p.empresa_id=l.empresa_id and p.id=p_pedido and p.estado<>'recusado'
  join ed_privado.publicacoes pb on pb.empresa_id=l.empresa_id
  join ed_privado.fichas_revisoes f on f.empresa_id=pb.empresa_id and f.revisao=pb.revisao_aprovada
  cross join lateral public.acompanhar_pedido(l.slug_co,p.id) estado(dados)
  where l.estado in ('aberta','fechada') and f.whatsapp_comercial is not null
    and not exists(select 1 from public.pagamentos_online pg
      where pg.empresa_id=l.empresa_id and pg.pedido_id=p.id and pg.confirmado_em is null)
    and not coalesce((estado.dados->>'cancelado')::boolean,false)
    and (not (coalesce((estado.dados->>'pix_sandbox')::boolean,false)
      or coalesce((estado.dados->>'pix_producao')::boolean,false))
      or coalesce((estado.dados->>'pix_confirmado')::boolean,false))
$$;
commit;
