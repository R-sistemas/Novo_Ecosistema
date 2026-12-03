-- Objetos privados e imutáveis para as mídias validadas da Estação Delivery.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
  values('ed-rascunhos','ed-rascunhos',false,409600,array['image/webp']);

create policy ed_arquivos_so_servidor on storage.objects as restrictive
  for all to anon,authenticated using(bucket_id <> 'ed-rascunhos')
  with check(bucket_id <> 'ed-rascunhos');

create function public.ed_cg_midia_acesso(p_empresa uuid,p_chave text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  autor uuid := ed_privado.cg_autor(p_empresa,'ed_cg',p_chave is null);
  objeto text;
begin
  if p_chave is not null then
    select objeto_privado into objeto from ed_privado.midias where empresa_id=p_empresa and chave=p_chave;
    if not found then raise no_data_found; end if;
  elsif not exists(select 1 from ed_privado.estabelecimentos where empresa_id=p_empresa) then
    raise invalid_parameter_value using message='Vínculo com cidade necessário';
  elsif (select count(*) from ed_privado.midias where empresa_id=p_empresa and verificada_em>=statement_timestamp()-interval '24h')>=30 then
    raise sqlstate 'P0429' using message='Limite diário de mídias';
  end if;
  return jsonb_build_object('ator',autor,'objeto',objeto);
end
$$;

create function public.ed_servico_registrar_midia(p_empresa uuid,p_autor uuid,p_chave text)
returns text language plpgsql security definer set search_path='' as $$
declare objeto text := p_empresa::text||'/'||p_chave||'.webp';
begin
  perform 1 from public.empresas where id=p_empresa for update;
  if not ed_privado.flag_ativa(p_empresa,'ed_cg') or not public.licenca_operacao_permitida(p_empresa)
    or not exists(select 1 from ed_privado.estabelecimentos where empresa_id=p_empresa)
    or not exists(select 1 from public.membros where empresa_id=p_empresa and usuario_id=p_autor and papel='gestor')
    then raise insufficient_privilege; end if;
  if p_chave is null or p_chave collate "C" !~ '^[0-9a-f]{32}$'
    or not exists(select 1 from storage.objects where bucket_id='ed-rascunhos' and name=objeto)
    then raise invalid_parameter_value; end if;
  if exists(select 1 from ed_privado.midias where empresa_id=p_empresa and chave=p_chave) then return p_chave; end if;
  if (select count(*) from ed_privado.midias where empresa_id=p_empresa and verificada_em>=clock_timestamp()-interval '24h')>=30 then
    raise sqlstate 'P0429' using message='Limite diário de mídias';
  end if;
  insert into ed_privado.midias(empresa_id,chave,objeto_privado,mime,verificada_em)
    values(p_empresa,p_chave,objeto,'image/webp',clock_timestamp());
  return p_chave;
end
$$;
revoke all on function public.ed_cg_midia_acesso(uuid,text),public.ed_servico_registrar_midia(uuid,uuid,text)
  from public,anon,authenticated,service_role;
grant execute on function public.ed_cg_midia_acesso(uuid,text) to authenticated;
grant execute on function public.ed_servico_registrar_midia(uuid,uuid,text) to service_role;
commit;
