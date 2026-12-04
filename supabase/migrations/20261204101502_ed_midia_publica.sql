begin;
create function public.ed_servico_midia_publica(p_alias text,p_caminho text,p_chave text)
returns text language sql stable security definer set search_path='' as $$
  select m.objeto_privado
  from ed_privado.diretorio_4a l
  join ed_privado.midias m on m.empresa_id=l.empresa_id and m.chave=p_chave
  join storage.objects o on o.bucket_id='ed-rascunhos' and o.name=m.objeto_privado
  where l.alias=p_alias and l.caminho=p_caminho
    and p_chave collate "C" ~ '^[0-9a-f]{32}$'
    and p_chave in (l.logo,l.foto) and m.mime='image/webp'
    and m.objeto_privado=l.empresa_id::text||'/'||p_chave||'.webp'
$$;
revoke all on function public.ed_servico_midia_publica(text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.ed_servico_midia_publica(text,text,text) to service_role;
commit;
