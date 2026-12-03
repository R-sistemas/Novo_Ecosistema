\set ON_ERROR_STOP on
set client_min_messages = warning;
create function pg_temp.ok(condicao boolean, caso text) returns text language plpgsql as $$
begin
  if condicao is distinct from true then raise exception 'FALHOU: %',caso; end if;
  return 'PASS ' || caso;
end
$$;

\if :fase_base
create schema ed_teste;
create function ed_teste.id(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid
$$;
grant usage on schema ed_teste to anon,authenticated,service_role;
insert into auth.users(id) select ed_teste.id(n) from unnest(array[1,2,3]) n;
insert into painel_privado.vinculos_centrais values(ed_teste.id(1),'central');
insert into public.empresas(id,nome,cardapio_slug) values
  (ed_teste.id(11),'Loja fictícia A','ed-ficticia-a'),(ed_teste.id(12),'Loja fictícia B','ed-ficticia-b');
insert into public.membros values(ed_teste.id(11),ed_teste.id(2),'gestor'),
  (ed_teste.id(12),ed_teste.id(3),'gestor');
insert into public.produtos(id,empresa_id,codigo,nome,preco_centavos,ativo,visivel_cardapio) values
  (ed_teste.id(31),ed_teste.id(11),'A1','Produto fictício A',1200,true,true),
  (ed_teste.id(32),ed_teste.id(12),'B1','Produto fictício B',1400,true,true);
create function ed_teste.carrinho(n int) returns jsonb language sql immutable as $$
  select jsonb_build_array(jsonb_build_object('produto_id',ed_teste.id(n),'quantidade',1))
$$;
set role anon;
select pg_temp.ok(public.enviar_pedido('ed-ficticia-a',ed_teste.id(51),'Pessoa fictícia',null,ed_teste.carrinho(31))
  = ed_teste.id(51),'RPC de pedido na base anterior à ED');
reset role;
create table ed_teste.estado as select
  public.ver_cardapio('ed-ficticia-a')::jsonb catalogo,
  public.acompanhar_pedido('ed-ficticia-a',ed_teste.id(51))::jsonb acompanhamento;
\else

select pg_temp.ok(not exists (select 1 from ed_privado.rollout)
  and not ed_privado.flag_ativa(ed_teste.id(11),'ed_agenda'),'ausente equivale a falso');
select pg_temp.ok(not has_schema_privilege('anon','ed_privado','USAGE')
  and not has_schema_privilege('authenticated','ed_privado','USAGE')
  and not has_schema_privilege('service_role','ed_privado','USAGE')
  and not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='ed_privado' and c.relkind='r' and not c.relrowsecurity),'RLS e isolamento do esquema');
set role anon;
do $$ begin
  begin perform id from ed_privado.cidades; raise exception 'anon leu o esquema';
  exception when insufficient_privilege then null; end;
  begin perform public.ed_servico_diretorio('ed-a',24); raise exception 'anon executou projeção privada';
  exception when insufficient_privilege then null; end;
end $$;
select pg_temp.ok(public.enviar_pedido('ed-ficticia-b',ed_teste.id(52),'Pessoa fictícia',null,ed_teste.carrinho(32))
  = ed_teste.id(52),'flag ausente preserva criação no CO');
reset role;
select pg_temp.ok(catalogo=public.ver_cardapio('ed-ficticia-a')::jsonb
  and acompanhamento=public.acompanhar_pedido('ed-ficticia-a',ed_teste.id(51))::jsonb,
  'paridade exata de catálogo e acompanhamento com a base') from ed_teste.estado;

insert into ed_privado.cidades(id,municipio_ibge,uf,nome_exibicao,estado) values
  (ed_teste.id(21),5222005,'GO','Cidade fictícia A','habilitada'),
  (ed_teste.id(22),5220603,'GO','Cidade fictícia B','habilitada');
insert into ed_privado.aliases_cidade(alias,cidade_id,estado) values
  ('ed-a',ed_teste.id(21),'canonico'),('ed-b',ed_teste.id(22),'canonico');
do $$ begin
  begin insert into ed_privado.aliases_cidade(alias,cidade_id,estado) values('ed-a',ed_teste.id(22),'legado');
    raise exception 'Alias duplicado aceito'; exception when unique_violation then null; end;
  begin insert into ed_privado.aliases_cidade(alias,cidade_id,estado) values('ed-c',ed_teste.id(22),'canonico');
    raise exception 'Segundo alias canônico aceito'; exception when unique_violation then null; end;
  begin insert into ed_privado.aliases_cidade(alias,cidade_id,estado) values('ED-Á',ed_teste.id(22),'legado');
    raise exception 'Alias inválido aceito'; exception when check_violation then null; end;
  begin update ed_privado.aliases_cidade set cidade_id=ed_teste.id(22) where alias='ed-a';
    raise exception 'Alias transferido'; exception when check_violation then null; end;
end $$;
\echo PASS alias duplicado, segundo canonico, ASCII e identidade
insert into ed_privado.estabelecimentos(empresa_id,cidade_id,slug_publico) values
  (ed_teste.id(11),ed_teste.id(21),'loja'),(ed_teste.id(12),ed_teste.id(22),'loja');
do $$ begin
  begin update ed_privado.estabelecimentos set cidade_id=ed_teste.id(21) where empresa_id=ed_teste.id(12);
    raise exception 'Rota duplicada aceita'; exception when unique_violation then null; end;
end $$;
update ed_privado.estabelecimentos set slug_publico='loja-nova' where empresa_id=ed_teste.id(11);
select pg_temp.ok(exists(select 1 from ed_privado.rotas_legadas where cidade_id=ed_teste.id(21)
  and slug_publico='loja' and empresa_id=ed_teste.id(11)),'rota antiga reservada no mesmo corte');
do $$ begin
  begin update ed_privado.estabelecimentos set cidade_id=ed_teste.id(21) where empresa_id=ed_teste.id(12);
    raise exception 'Rota histórica reatribuída'; exception when unique_violation then null; end;
end $$;

insert into ed_privado.rollout(empresa_id,ed_ca,ed_publica) values
  (ed_teste.id(11),true,true),(ed_teste.id(12),true,true);
insert into ed_privado.midias(empresa_id,chave,objeto_privado,mime,verificada_em) values
  (ed_teste.id(12),repeat('b',32),ed_teste.id(12)::text||'/'||repeat('b',32)||'.png','image/png',clock_timestamp());
do $$ begin
  begin insert into ed_privado.fichas_revisoes(empresa_id,revisao,revisao_vinculo,autor_id,nome,segmento,foto_chave)
    values(ed_teste.id(11),1,2,ed_teste.id(2),'A','Café',repeat('b',32));
    raise exception 'Mídia de outra empresa aceita'; exception when foreign_key_violation then null; end;
end $$;
insert into ed_privado.fichas_revisoes(empresa_id,revisao,revisao_vinculo,autor_id,nome,segmento,foto_chave) values
  (ed_teste.id(11),1,2,ed_teste.id(2),'Loja A','Café',null),
  (ed_teste.id(12),1,1,ed_teste.id(3),'Loja B','Padaria',repeat('b',32));
update ed_privado.fichas_revisoes set estado='enviada';
do $$ begin
  begin update ed_privado.fichas_revisoes set nome='alteração' where empresa_id=ed_teste.id(11);
    raise exception 'Ficha enviada foi editada'; exception when check_violation then null; end;
end $$;
set role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',ed_teste.id(2),'aal','aal2')::text,false) is not null;
do $$ begin
  begin perform public.ed_ca_emitir_preview(ed_teste.id(12),1);
    raise exception 'Gestor abriu prévia alheia'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims',jsonb_build_object('sub',ed_teste.id(1),'aal','aal2')::text,false) is not null;
do $$
declare t text;
begin
  t:=public.ed_ca_emitir_preview(ed_teste.id(11),1);
  if length(t)<>64 or public.ed_ca_ler_preview(t)->>'nome'<>'Loja A' then raise exception 'Prévia inválida'; end if;
  perform public.ed_ca_emitir_preview(ed_teste.id(11),1);
  begin perform public.ed_ca_ler_preview(t); raise exception 'Prévia revogada lida';
    exception when no_data_found then null; end;
end $$;
select pg_temp.ok(public.ed_ca_aprovar_ficha(ed_teste.id(11),1,0,ed_teste.id(61))=1
  and public.ed_ca_aprovar_ficha(ed_teste.id(11),1,0,ed_teste.id(61))=1,'aprovação CAS e replay');
select pg_temp.ok(public.ed_ca_aprovar_ficha(ed_teste.id(12),1,0,ed_teste.id(62))=1,'aprovação da segunda loja');
do $$ begin
  begin perform public.ed_ca_configurar_retirada(ed_teste.id(11),0,true,null,ed_teste.id(63));
    raise exception 'Retirada sem endereço aceita'; exception when invalid_parameter_value then null; end;
end $$;
select pg_temp.ok((public.ed_ca_configurar_retirada(ed_teste.id(11),0,true,'Rua Fictícia 42',ed_teste.id(64))->>'habilitada')::boolean,
  'CA habilita retirada com endereço validado');
select pg_temp.ok((public.ed_ca_configurar_retirada(ed_teste.id(11),0,true,'Rua Fictícia 42',ed_teste.id(64))->>'revisao')::int=1,'replay de configuração de retirada');
reset role;
select pg_temp.ok(not exists(select 1 from ed_privado.retirada where empresa_id=ed_teste.id(12))
  and (select count(*)=1 from painel_privado.auditoria where acao='ed.retirada.configurar'),
  'retirada isolada por empresa e mudança auditada uma vez');
set role service_role;
select pg_temp.ok((select count(*)=1 and min(nome)='Loja A' from public.ed_servico_diretorio('ed-a',24))
  and (select count(*)=1 and min(nome)='Loja B' from public.ed_servico_diretorio('ed-b',24)),
  'projeção de duas empresas isolada por cidade');
select pg_temp.ok((select array(select jsonb_object_keys(to_jsonb(d)) order by 1) =
  array['alias','caminho','cidade','compartilhar','estado','foto','logo','nome','revisao','segmento','uf']
  from public.ed_servico_diretorio('ed-a',24) d),'whitelist da projeção sem UUID, endereço e contatos');
select pg_temp.ok(public.ed_servico_contar('ed-a','visita_cidade',null,null)
  and public.ed_servico_contar('ed-a','clique_co','/loja-nova','vitrine')
  and public.ed_servico_contar('ed-a','clique_co','/loja-nova','direto'),'contador por tipo e origem');
select public.ed_servico_atribuir_pedido(ed_teste.id(51),ed_teste.id(11),'vitrine','ed-a');
select public.ed_servico_atribuir_pedido(ed_teste.id(51),ed_teste.id(11),'vitrine','ed-a');
select public.ed_servico_atribuir_pedido(ed_teste.id(52),ed_teste.id(12),'direto',null);
do $$ begin
  begin perform public.ed_servico_atribuir_pedido(ed_teste.id(51),ed_teste.id(12),'direto',null);
    raise exception 'Pedido atribuído ao tenant errado'; exception when no_data_found then null; end;
  begin perform public.ed_servico_atribuir_pedido(ed_teste.id(51),ed_teste.id(11),'direto',null);
    raise exception 'Origem reescrita'; exception when unique_violation then null; end;
end $$;
reset role;
select pg_temp.ok((select count(*)=3 from ed_privado.metricas_diarias)
  and (select count(*)=2 from ed_privado.origens_pedido),'origem privada, vinculada e idempotente');

insert into ed_privado.agendas(empresa_id,fuso,autor_id) values(ed_teste.id(11),'America/Sao_Paulo',ed_teste.id(2));
insert into ed_privado.turnos values(ed_teste.id(11),1,1,540,720),(ed_teste.id(11),1,2,1320,1560);
do $$ begin
  begin insert into ed_privado.turnos values(ed_teste.id(11),1,3,730,800);
    raise exception 'Terceiro turno aceito'; exception when check_violation then null; end;
  begin insert into ed_privado.turnos values(ed_teste.id(11),2,1,60,180);
    raise exception 'Turnos sobrepostos na virada'; exception when check_violation then null; end;
end $$;
select pg_temp.ok(ed_privado.agenda_efetiva(ed_teste.id(11),'2026-12-08 01:59:59-03')='aberta'
  and ed_privado.agenda_efetiva(ed_teste.id(11),'2026-12-08 02:00:00-03')='fora_do_horario'
  and ed_privado.agenda_efetiva(ed_teste.id(11),'2026-12-07 12:00:00-03')='fora_do_horario',
  'dois turnos, virada civil e fim exclusivo');
insert into ed_privado.excecoes_agenda(empresa_id,data_local,tipo,autor_id,motivo)
  values(ed_teste.id(11),'2026-12-08','fechada',ed_teste.id(1),'Feriado fictício');
select pg_temp.ok(ed_privado.agenda_efetiva(ed_teste.id(11),'2026-12-08 00:00:00-03')='fora_do_horario',
  'exceção de data corta turno anterior');
update ed_privado.rollout set ed_agenda=true where empresa_id=ed_teste.id(11);
insert into ed_privado.comandos_agenda values
  (ed_teste.id(11),'CG','ABERTO',tstzrange(clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 hour'),ed_teste.id(2),'Abertura fictícia'),
  (ed_teste.id(11),'CA','FECHADO',tstzrange(clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 hour'),ed_teste.id(1),'Pausa fictícia');

set role anon;
do $$ begin
  begin perform public.enviar_pedido('ed-ficticia-a',ed_teste.id(53),'Pessoa fictícia',null,ed_teste.carrinho(31));
    raise exception 'Pedido novo aceito durante pausa';
  exception when raise_exception then if sqlerrm<>'pausa' then raise; end if; end;
end $$;
select pg_temp.ok(public.enviar_pedido('ed-ficticia-a',ed_teste.id(51),'Pessoa fictícia',null,ed_teste.carrinho(31))
  =ed_teste.id(51),'replay da primeira empresa após fechamento');
select pg_temp.ok(public.enviar_pedido('ed-ficticia-b',ed_teste.id(54),'Pessoa fictícia',null,ed_teste.carrinho(32))
  =ed_teste.id(54),'pausa de A não interfere na segunda empresa');
reset role;
select pg_temp.ok(not exists(select 1 from public.pedidos_online where id=ed_teste.id(53))
  and (select count(*)=1 from public.pedidos_online where id=ed_teste.id(51)),
  'bloqueio sem efeitos e replay sem duplicação');
insert into painel_privado.central_suspensoes values(ed_teste.id(11),'suspensa',1);
select pg_temp.ok(not exists(select 1 from public.ed_servico_diretorio('ed-a',24))
  and exists(select 1 from public.ed_servico_diretorio('ed-b',24)),'suspensão remove apenas a loja afetada');
set role anon;
do $$ begin
  begin perform public.enviar_pedido('ed-ficticia-a',ed_teste.id(55),'Pessoa fictícia',null,ed_teste.carrinho(31));
    raise exception 'Pedido novo aceito durante suspensão';
  exception when sqlstate 'P0751' then null; end;
end $$;
select pg_temp.ok(public.acompanhar_pedido('ed-ficticia-a',ed_teste.id(51)) is not null,'acompanhamento após suspensão');
reset role;
delete from painel_privado.central_suspensoes where empresa_id=ed_teste.id(11);
update ed_privado.rollout set ed_agenda=false where empresa_id=ed_teste.id(11);
set role anon;
select pg_temp.ok(public.enviar_pedido('ed-ficticia-a',ed_teste.id(56),'Pessoa fictícia',null,ed_teste.carrinho(31))
  =ed_teste.id(56),'rollback da flag restaura admissão do legado');
reset role;

insert into ed_privado.fichas_revisoes(empresa_id,revisao,revisao_vinculo,autor_id,nome,segmento)
  values(ed_teste.id(11),2,2,ed_teste.id(2),'Loja A2','Café'),(ed_teste.id(11),3,2,ed_teste.id(2),'Loja A3','Café');
update ed_privado.fichas_revisoes set estado='enviada' where empresa_id=ed_teste.id(11) and revisao in (2,3);
update ed_privado.rollout set ed_cg=true where empresa_id in (ed_teste.id(11),ed_teste.id(12));
set role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',ed_teste.id(3),'aal','aal2')::text,false) is not null;
select pg_temp.ok(public.ed_salvar_agenda(ed_teste.id(12),0,'UTC',null,'[]',false,ed_teste.id(71))=1,
  'gestor salva agenda apenas do próprio estabelecimento');
do $$ begin
  begin perform public.ed_salvar_agenda(ed_teste.id(11),0,'UTC',null,'[]',false,ed_teste.id(72));
    raise exception 'Gestor reescreveu agenda alheia'; exception when insufficient_privilege then null; end;
  begin perform public.ed_salvar_agenda(ed_teste.id(12),0,'UTC',null,'[]',false,ed_teste.id(73));
    raise exception 'Versão stale reescreveu agenda'; exception when unique_violation then null; end;
end $$;
reset role;

\endif
