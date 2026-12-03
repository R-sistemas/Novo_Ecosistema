\set ON_ERROR_STOP on
set statement_timeout='14s';
set role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub',ed_teste.id(1),'aal','aal2')::text,false) is not null;
\if :{?sessao_A}
begin;
select 'A backend=' || pg_backend_pid();
select public.ed_ca_aprovar_ficha(ed_teste.id(11),2,1,ed_teste.id(65));
select pg_sleep(3);
commit;
\echo PASS sessão A publicou a revisão 2 e liberou a trava
\else
select pg_sleep(1);
select 'B backend=' || pg_backend_pid();
do $$
begin
  begin
    perform public.ed_ca_aprovar_ficha(ed_teste.id(11),3,1,ed_teste.id(66));
    raise exception 'Segunda aprovação ignorou CAS';
  exception when unique_violation then
    if sqlerrm <> 'Publicação ou vínculo mudou' then raise; end if;
  end;
end
$$;
\echo PASS sessão B rejeitou aprovação concorrente com revisão anterior
\endif
reset role;
