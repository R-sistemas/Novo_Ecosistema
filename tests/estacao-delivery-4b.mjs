import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { baseHost, vila, outra, lojaCafe } from "./estacao-delivery-4a-fixture.mjs";
import { id } from "./estacao-delivery-ca-ambiente.mjs";
import { caminhoCafe, mesaCafe, mesaOutra, outroPedido, produto, montar4B } from "./estacao-delivery-4b-fixture.mjs";
import { conferirChrome4B } from "./estacao-delivery-4b-browser.mjs";

test("CO canônico com isolamento de cidade, checkout e continuidade", async t=>{
  const h=await montar4B();
  t.after(()=>h.fechar());
  const {db,pedir,rpc}=h;
  assert.equal((await pedir(vila,caminhoCafe)).code,404);
  assert.match((await pedir(vila,"/")).body,/cardapio.html\?loja=co-loja-1/);
  await h.publicar();
  const grants=(await db.query(`select
    has_function_privilege('anon','public.ed_servico_co_canonico(text,text,uuid,uuid)','execute') anon_contexto,
    has_function_privilege('service_role','public.ed_servico_co_canonico(text,text,uuid,uuid)','execute') servico_contexto,
    has_function_privilege('anon','public.ed_co_suporte_pedido(text,text,uuid)','execute') anon_suporte`)).rows[0];
  assert.deepEqual(grants,{anon_contexto:false,servico_contexto:true,anon_suporte:true});
  await db.query("update ed_privado.rollout set ed_publica=false where cidade_id=$1",[id(41)]);
  assert.equal((await pedir(vila,caminhoCafe)).code,404);
  await db.query("update ed_privado.rollout set ed_publica=true where cidade_id=$1",[id(41)]);
  const livre=await pedir(vila,caminhoCafe);
  assert.equal(livre.code,200);
  assert.match(livre.body,/Café do Bosque/);
  assert.match(livre.body,/href="\/checkout-entrega.css"/);
  const contexto=JSON.parse(/type="application\/json">([^<]*)<\/script>/.exec(livre.body)[1]);
  assert.deepEqual(contexto,{slug:"co-loja-1",alias:"vila-ensaio",caminho:caminhoCafe,base:"https://"+vila+"/",estado:"aberta"});
  assert.doesNotMatch(livre.body,/Rua de Retirada|DADO PRIVADO|556200000000|fixture-co|fixture-ed|instalar-pwa.mjs/);
  assert.equal(livre.headers["cache-control"],"no-store");
  assert.equal((await pedir(vila,caminhoCafe,{method:"HEAD"})).body,"");
  assert.equal((await pedir(baseHost,"/vila-ensaio"+caminhoCafe)).code,200);
  assert.equal((await pedir(outra,"/outra-loja")).code,200);
  for(const path of ["/loja-1","/outro-setor/loja-1",caminhoCafe+"/", "/outra-loja",
      caminhoCafe+"?loja=co-outra-loja",caminhoCafe+"?pedido="+outroPedido,caminhoCafe+"?mesa="+mesaOutra,
      "/centro%2Floja-1","/centro/%252e%252e/loja-1"]){
    assert.equal((await pedir(vila,path)).code,404,path);
  }
  assert.equal((await pedir(vila,caminhoCafe+"?mesa="+mesaCafe)).headers["x-robots-tag"],"noindex, nofollow");
  assert.equal(await rpc("ed_co_suporte_pedido",{p_alias:"vila-ensaio",p_caminho:caminhoCafe,p_pedido:outroPedido}),null);
  assert.match((await pedir(vila,"/")).body,/\/centro\/loja-1#origem=vitrine/);

  const {entrega,retirada,mesa}=await conferirChrome4B(h);
  assert.equal(h.chamadas.length,1);
  assert.equal(h.chamadas[0].p_slug,"co-loja-1");
  const dados=await db.query(`select p.id,p.mesa,p.empresa_id,p.total_centavos,d.pagamento,s.endereco retirada
    from public.pedidos_online p left join public.entregas_pedido d on d.pedido_id=p.id
    left join ed_privado.retiradas_pedido s on s.pedido_id=p.id where p.id in ($1,$2,$3)`,[entrega,retirada,mesa]);
  assert.equal(dados.rows.length,3);
  assert.ok(dados.rows.every(p=>p.empresa_id===lojaCafe));
  assert.equal(dados.rows.find(p=>p.id===entrega).pagamento,"na_entrega");
  assert.equal(Number(dados.rows.find(p=>p.id===entrega).total_centavos),1700);
  assert.equal(dados.rows.find(p=>p.id===mesa).mesa,21);
  assert.match(dados.rows.find(p=>p.id===retirada).retirada,/Rua de Retirada Fictícia/);

  await db.query("update ed_privado.comandos_agenda set modo='FECHADO' where empresa_id=$1",[lojaCafe]);
  const fechado=await pedir(vila,caminhoCafe);
  assert.equal(fechado.code,200);
  assert.match(fechado.body,/Loja fechada para novos pedidos/);
  assert.match(fechado.body,/"estado":"fechada"/);
  await assert.rejects(rpc("enviar_pedido",{p_slug:"co-loja-1",p_id:randomUUID(),p_cliente:"Bloqueado",p_mesa:mesaCafe,
    p_itens:[{produto_id:produto,quantidade:1}]}),/pausa|fechad|indispon/);
  assert.equal((await pedir(vila,caminhoCafe+"?pedido="+entrega)).code,200);
  assert.equal((await rpc("acompanhar_pedido",{p_slug:"co-loja-1",p_id:entrega})).estado,"novo");

  await db.query("insert into painel_privado.central_suspensoes values($1,'suspensa',1)",[lojaCafe]);
  let indisponivel=await pedir(vila,caminhoCafe);
  assert.equal(indisponivel.code,200);
  assert.equal(indisponivel.headers["x-robots-tag"],"noindex, nofollow");
  assert.doesNotMatch(indisponivel.body,/Café do Bosque|co-loja-1|ed-contexto-co/);
  for(const idPedido of [entrega,retirada,mesa]){
    const consulta=await pedir(vila,caminhoCafe+"?pedido="+idPedido);
    assert.equal(consulta.code,200);
    assert.match(consulta.body,/"estado":"acompanhamento"/);
    assert.doesNotMatch(consulta.body,/Café do Bosque|Rua de Retirada/);
  }
  assert.equal((await pedir(vila,caminhoCafe+"?mesa="+mesaCafe)).code,200);
  await db.query("delete from painel_privado.central_suspensoes where empresa_id=$1",[lojaCafe]);
  await db.query("update ed_privado.publicacoes set estado='despublicada' where empresa_id=$1",[lojaCafe]);
  indisponivel=await pedir(vila,caminhoCafe);
  assert.equal(indisponivel.code,200);
  assert.doesNotMatch(indisponivel.body,/Café do Bosque|ed-contexto-co/);
  assert.equal((await pedir(vila,caminhoCafe+"?pedido="+entrega)).code,200);
  await db.query("insert into ed_privado.estabelecimentos(empresa_id,cidade_id,slug_publico) values($1,$2,'nunca-publicada')",[id(11),id(41)]);
  assert.equal((await pedir(vila,"/nunca-publicada")).code,404);
  console.log("PASS SQL e slot: flags, tupla, whitelist, ACL de pedido/mesa, valores, fechamento, suspensão e despublicação");
});
