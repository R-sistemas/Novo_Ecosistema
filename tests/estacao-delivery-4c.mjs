import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { id, projeto } from "./estacao-delivery-ca-ambiente.mjs";
import { baseHost, hostCo, lojaCafe, outra, vila } from "./estacao-delivery-4a-fixture.mjs";
import { caminhoCafe, mesaCafe, montar4B, outroPedido } from "./estacao-delivery-4b-fixture.mjs";
import { chromeDaFase4C } from "./estacao-delivery-4c-browser.mjs";
import { conferirPwa4C } from "./estacao-delivery-4c-pwa.mjs";

const out=process.env.ED_TEST_EVIDENCIA ?? join(projeto,"_arquivo_morto/painel-evidencia-historico/vitrine-estacao-delivery/FASE4C-METRICAS-SEO-PWA");
const proximo=req=>req.body.match(/#origem=vitrine&amp;prova=([\w.-]+)/)?.[1];

test("4C · métricas, admissão, SEO e PWA nas origens fictícias",async t=>{
  const h=await montar4B();
  t.after(()=>h.fechar());
  const {db,pedir,rpc}=h;
  await mkdir(out,{recursive:true});
  await h.publicar();
  await db.query("insert into ed_privado.rollout(empresa_id,ed_publica,ed_co_canonico) values($1,true,false)",[id(53)]);
  const post=(host,rota,body,extra={})=>pedir(host,rota,{method:"POST",body,ip:"127.0.0.9",
    headers:{origin:"https://"+host,"content-type":"application/json",...extra}});
  assert.equal((await post(vila,"/_ed/evento",{tipo:"pagina_cidade"})).code,404);
  assert.equal((await pedir(vila,"/sitemap.xml")).code,404);
  assert.equal((await pedir(baseHost,"/ed.webmanifest")).code,404);
  Object.assign(process.env,{ED_METRICAS:"1",ED_SEO:"1",ED_PWA:"1",ED_ORIGEM_SECRET:"fixture-fase-4c-chave-de-assinatura-apenas-homologacao"});
  await db.query("update ed_privado.rollout set ed_pwa=true where cidade_id=$1",[id(41)]);
  await db.query("update ed_privado.rollout set ed_metricas_legado=true where empresa_id=$1",[lojaCafe]);

  const arte=await pedir(vila,"/_ed/capa.png");
  assert.equal(arte.headers["content-type"],"image/png");
  assert.deepEqual([...arte.body.subarray(0,4)],[137,80,78,71]);
  const diretorio=await pedir(vila,"/");
  assert.equal(diretorio.code,200);
  assert.match(diretorio.body,/property="og:title" content="Vila Ensaio/);
  assert.match(diretorio.body,/name="twitter:card" content="summary_large_image"/);
  const prova=proximo(diretorio);
  assert.ok(prova);
  const perfil=await pedir(vila,caminhoCafe);
  assert.match(perfil.body,/<title>Café do Bosque \| Cardápio em Vila Ensaio<\/title>/);
  assert.match(perfil.body,/property="og:image" content="https:\/\//);
  assert.match(perfil.body,/property="og:url" content="https:\/\/vila-ensaio\.estacao-teste\.invalid\/centro\/loja-1"/);
  assert.equal((perfil.body.match(/rel="canonical"/g)??[]).length,1);
  assert.equal((await pedir(vila,caminhoCafe+"?mesa="+mesaCafe)).headers["x-robots-tag"],"noindex, nofollow");
  assert.equal((await pedir(vila,"/?q=Café")).headers["x-robots-tag"],"noindex, nofollow");
  const sitemap=(await pedir(vila,"/sitemap.xml")).body;
  assert.match(sitemap,/centro\/loja-1/);
  const enderecos=[...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>new URL(m[1]));
  assert.ok(enderecos.every(u=>u.hostname===vila && !u.search && !u.hash && u.pathname!=="/loja-3"));
  assert.doesNotMatch((await pedir(baseHost,"/sitemap.xml")).body,/vila-ensaio|outra-vila/);
  assert.match((await pedir(vila,"/robots.txt")).body,/Sitemap: https:\/\/vila-ensaio\.estacao-teste\.invalid\/sitemap.xml/);
  assert.equal((await pedir("desconhecida."+baseHost,"/robots.txt")).code,404);
  assert.equal((await pedir(vila,"/ed-sw.js")).code,404);
  const seletor=await pedir(baseHost,"/");
  const provaCidade=seletor.body.match(/data-cidade="vila-ensaio" data-ed-prova="([^"]+)"/)?.[1];
  assert.ok(provaCidade);
  assert.equal((await post(baseHost,"/_ed/evento",{tipo:"escolha_cidade",prova:provaCidade})).code,204);
  assert.equal((await post(baseHost,"/_ed/evento",{tipo:"troca_cidade",prova:provaCidade})).code,204);
  for(const dados of [{tipo:"pagina_cidade",cidade:"outra-vila"},{tipo:"pagina_cidade",pedido:outroPedido},
      {tipo:"pagina_cidade",telefone:"000"},{tipo:"pagina_cidade",latitude:0},{tipo:"pagina_cidade",referrer:"/"},
      {tipo:"visita_cidade"},{tipo:"clique_co",caminho:"/"+outroPedido},{tipo:"clique_co",caminho:caminhoCafe+"?pedido=x"}]){
    assert.equal((await post(vila,"/_ed/evento",dados)).code,400);
  }
  assert.equal((await post(vila,"/_ed/evento?forjado=1",{tipo:"pagina_cidade"})).code,400);
  assert.equal((await post(vila,"/_ed/evento?ed_publica=1",{tipo:"pagina_cidade"})).code,400);
  assert.equal((await post(vila,"/_ed/evento?ed_rota=%2F_ed%2Fevento",{tipo:"pagina_cidade"})).code,400);
  assert.equal((await post(vila,"/_ed/evento",{tipo:"pagina_cidade"},{origin:"https://"+outra})).code,400);
  assert.equal((await post(vila,"/_ed/evento",{tipo:"clique_co",caminho:"/outra-loja"})).code,404);

  const replay=randomUUID();
  const reserva={pedido:replay,slug:"co-loja-1",caminho:caminhoCafe,prova};
  assert.equal((await post(outra,"/_ed/origem",reserva)).code,400);
  assert.equal((await post(vila,"/_ed/origem",{...reserva,prova:prova.replace(/\..+$/,".a".padEnd(44,"a"))})).code,400);
  assert.equal((await post(vila,"/_ed/origem",reserva)).code,204);
  assert.equal((await post(vila,"/_ed/origem",reserva)).code,204);
  assert.equal((await db.query("select count(*) n from ed_privado.origens_pedido")).rows[0].n,0);

  const pedidos=await chromeDaFase4C(h,out);
  const origem=async p=>(await db.query("select origem_descoberta,cidade_id from ed_privado.origens_pedido where pedido_id=$1",[p])).rows[0];
  assert.deepEqual(await origem(pedidos.vitrine),{origem_descoberta:"vitrine",cidade_id:id(41)});
  assert.deepEqual(await origem(pedidos.direto),{origem_descoberta:"direto",cidade_id:null});
  assert.deepEqual(await origem(pedidos.legado),{origem_descoberta:"direto",cidade_id:null});
  assert.equal(await origem(outroPedido),undefined);
  const suporte={p_alias:"vila-ensaio",p_caminho:caminhoCafe,p_pedido:pedidos.direto};
  assert.ok(await rpc("ed_co_suporte_pedido",suporte));
  await db.query("insert into public.provedores_pagamento(empresa_id,provedor,ambiente,credito_habilitado) values($1,'mercado_pago','sandbox',true) on conflict do nothing",[lojaCafe]);
  await db.query(`insert into public.pagamentos_online(pedido_id,empresa_id,provedor,ambiente,meio,valor_centavos)
    values($1,$2,'mercado_pago','sandbox','credito',1200)`,[pedidos.direto,lojaCafe]);
  assert.equal(await rpc("ed_co_suporte_pedido",suporte),null);
  assert.equal((await post(vila,"/_ed/origem",{...reserva,pedido:pedidos.vitrine})).code,404);
  await rpc("ed_servico_atribuir_pedido",{p_pedido:pedidos.vitrine,p_empresa:lojaCafe,p_origem:"vitrine",p_alias:"vila-ensaio"});
  const metricas=(await db.query("select evento,empresa_id,origem,contador from ed_privado.metricas_diarias")).rows;
  for(const evento of ["escolha_cidade","troca_cidade","visita_cidade","clique_co"]) assert.ok(metricas.some(m=>m.evento===evento));
  assert.ok(metricas.some(m=>m.evento==="clique_co" && m.empresa_id===lojaCafe && m.origem==="vitrine"));
  await db.exec(`insert into ed_privado.ca_controle(unica,ed_ca) values(true,true) on conflict(unica) do update set ed_ca=true;
    select set_config('request.jwt.claims','{"sub":"${id(1)}","aal":"aal2"}',false);`);
  const ca=(await db.query("select * from public.ed_ca_metricas(current_date-1,current_date+1)")).rows;
  assert.equal(Number(ca.find(m=>m.evento==="pedido_atribuido" && m.origem==="vitrine").contador),1);
  assert.equal(Number(ca.find(m=>m.evento==="pedido_atribuido" && m.origem==="direto").contador),2);
  for(let i=0;i<30;i++) assert.ok([204,429].includes((await post(vila,"/_ed/evento",{tipo:"pagina_cidade"})).code));
  assert.equal((await post(vila,"/_ed/evento",{tipo:"pagina_cidade"})).code,429);
  console.log("PASS métricas UTC, quota, schema fechado e atribuição por tenant na admissão; CA lê agregados reais");

  await conferirPwa4C(h,out);
  await db.query("insert into painel_privado.central_suspensoes values($1,'suspensa',1)",[lojaCafe]);
  const indisponivel=await pedir(vila,caminhoCafe);
  assert.match(indisponivel.body,/Estabelecimento indisponível/);
  assert.equal(indisponivel.headers["x-robots-tag"],"noindex, nofollow");
  assert.doesNotMatch((await pedir(vila,"/sitemap.xml")).body,/centro\/loja-1/);
  const segredoQuota=process.env.ED_PUBLICA_RATE_SECRET;
  process.env.ED_PUBLICA_RATE_SECRET="";
  const falhaTemporaria=await pedir(vila,"/sitemap.xml");
  process.env.ED_PUBLICA_RATE_SECRET=segredoQuota;
  assert.equal(falhaTemporaria.code,503);
  assert.equal(falhaTemporaria.headers["retry-after"],"60");
  console.log("PASS SEO HTML inicial, imagens, indexação por host, 503 e exclusão após suspensão");
});
