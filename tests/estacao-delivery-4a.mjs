import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { ferramentas, id, projeto } from "./estacao-delivery-ca-ambiente.mjs";
import { montar4A, baseHost, vila, outra, hostCo, chaveMidia, lojaCafe } from "./estacao-delivery-4a-fixture.mjs";

const slot="/api/foto-cardapio";
const { chromium }=createRequire(import.meta.url)(join(ferramentas,"catalogo-browser/node_modules/playwright-core"));
const capturas=process.env.ED_TEST_EVIDENCIA ?? join(projeto,"_arquivo_morto/painel-evidencia-historico/vitrine-estacao-delivery/FASE4A-DIRETORIO");

async function chrome(h) {
  const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
  const assets=new Set(["/style.css","/cardapio.css","/estacao-delivery/publica.css",
    "/estacao-delivery/interface/seletor-publico.mjs","/estacao-delivery/regras/localizacao-publica.mjs",
    "/estacao-delivery/dados/eventos-publicos.mjs"]);
  await mkdir(capturas,{recursive:true});
  try {
    for (const width of [360,1280]) {
      const page=await browser.newPage({viewport:{width,height:800},serviceWorkers:"block",
        geolocation:{latitude:-16.7,longitude:-48.5,accuracy:15},permissions:["geolocation"]});
      await page.route("**/*", async r=>{
        const u=new URL(r.request().url());
        if (![baseHost,vila,outra].includes(u.hostname)) return r.abort();
        if (assets.has(u.pathname)) {
          const body=await readFile(new URL(".."+u.pathname,import.meta.url));
          return r.fulfill({status:200,contentType:u.pathname.endsWith("css")?"text/css":"text/javascript",body});
        }
        const {code,headers,body}=await h.pedir(u.hostname,u.pathname+u.search,{ip:"127.0.0.3"});
        if (page.isClosed()) return;
        return r.fulfill({status:code,headers,body}).catch(e=>{if(!page.isClosed())throw e;});
      });
      await page.goto("https://"+baseHost+"/#trocar");
      await page.getByRole("heading",{name:"Escolha sua cidade"}).waitFor();
      assert.equal(await page.locator('[data-cidade="vila-vazia"]').count(),0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:join(capturas,"SELETOR-"+width+".png"),fullPage:true});
      await page.getByRole("button",{name:"Usar minha localização"}).click();
      await page.getByText("Parece que você está em Vila Ensaio.").waitFor();
      assert.equal(new URL(page.url()).hostname,baseHost);
      await page.getByRole("link",{name:"Confirmar cidade"}).click();
      await page.getByRole("heading",{name:"Vila Ensaio",exact:true}).waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:join(capturas,"DIRETORIO-"+width+".png"),fullPage:false});
      const busca=page.getByRole("searchbox");
      await busca.fill("Não existe");
      await busca.press("Enter");
      await page.getByText("Nenhum estabelecimento encontrado").waitFor();
      await page.getByRole("link",{name:"Limpar busca"}).click();
      await page.getByText("Café do Bosque",{exact:true}).waitFor();
      await page.goto("https://"+baseHost+"/");
      await page.waitForURL("https://"+vila+"/");
      await page.getByRole("link",{name:"Trocar cidade",exact:true}).first().click();
      await page.getByRole("heading",{name:"Escolha sua cidade"}).waitFor();
      await page.waitForLoadState("networkidle");
      await page.close();
    }
    console.log("PASS Chrome real em 360 e 1280 px, seletor, geolocalização confirmada, busca e troca");
  } finally { await browser.close(); }
}

test("Diretório, mídia e isolamento da Estação Delivery", async t=>{
  const h=await montar4A();
  t.after(()=>h.fechar());
  const {db,pedir,registro}=h;
  assert.equal((await pedir(vila,"/")).code,404);
  assert.doesNotMatch((await pedir(baseHost,"/")).body,/Vila Ensaio/);
  await db.exec("update ed_privado.rollout set ed_publica=true where cidade_id is not null");
  const raiz=await pedir(baseHost,"/");
  assert.match(raiz.body,/Vila Ensaio/);
  assert.doesNotMatch(raiz.body,/Vila Vazia/);
  assert.equal((await pedir("vila-vazia."+baseHost,"/")).code,404);
  const response=await pedir(vila,"/");
  assert.equal(response.code,200);
  assert.equal(response.headers["cache-control"],"no-store");
  assert.match(response.headers["content-security-policy"],/frame-ancestors 'none'/);
  assert.match(response.body,/O comércio de Vila Ensaio em um só lugar/);
  assert.match(response.body,/Café do Bosque/);
  assert.match(response.body,/Fechada/);
  assert.match(response.body,/https:\/\/co-teste\.invalid\/cardapio\.html\?loja=co-loja-1/);
  for (const secreto of [lojaCafe,"DADO PRIVADO","+556200000000","fixture-ed","Café da Serra"])
    assert.ok(!response.body.includes(secreto),secreto+" fora da projeção");
  assert.equal((response.body.match(/<article/g)??[]).length,24);
  const cursor=/cursor=([A-Za-z0-9_-]+)/.exec(response.body)?.[1];
  assert.ok(cursor);
  assert.equal(((await pedir(vila,"/?cursor="+cursor)).body.match(/<article/g)??[]).length,2);
  assert.equal((await pedir(outra,"/?cursor="+cursor)).code,400);
  assert.equal((await pedir(vila,"/?q=algo&cursor="+cursor)).code,400);
  const busca=await pedir(baseHost,"/vila-ensaio/?q=CAFE");
  assert.match(busca.body,/Café do Bosque/);
  assert.doesNotMatch(busca.body,/Café da Serra/);
  assert.equal(busca.headers["x-robots-tag"],"noindex, nofollow");
  assert.match((await pedir(vila,"/?q=inexistente")).body,/Nenhum estabelecimento encontrado/);
  assert.equal((await pedir(vila,"/",{method:"HEAD"})).body,"");

  const leituraAntes=registro.length;
  assert.equal((await pedir(vila,slot+"?ed_publica=1&ed_publica=2&manifesto=1&loja=co-loja-1")).code,404);
  for (const p of ["/%2fvila-ensaio","/%252fvila-ensaio","/vila-ensaio//","/./vila-ensaio","/a/../vila-ensaio","/vila-ensaio\\","/api","/_ed","/assets","/static","/admin","/.well-known"])
    assert.equal((await pedir(baseHost,p)).code,404,p);
  for (const host of ["falso.invalid","www."+baseHost,"duplo.alias."+baseHost])
    assert.equal((await pedir(host,slot+"?ed_publica=1&ed_rota=/")).code,404);
  assert.equal((await pedir(vila,"/",{forwarded:outra})).code,404);
  assert.equal((await pedir(vila,"/?cidade=outra-vila")).code,400);
  assert.equal(registro.length,leituraAntes);
  const chaveEd=process.env.ED_PUBLICA_SUPABASE_SERVICE_ROLE_KEY;
  try {
    process.env.ED_PUBLICA_SUPABASE_SERVICE_ROLE_KEY=process.env.SUPABASE_SERVICE_ROLE_KEY;
    assert.equal((await pedir(vila,"/")).code,503);
    assert.equal(registro.length,leituraAntes);
  } finally { process.env.ED_PUBLICA_SUPABASE_SERVICE_ROLE_KEY=chaveEd; }
  const tecnico=await pedir(vila,slot+"?ed_publica=1&ed_rota=/");
  assert.equal(tecnico.code,200);
  assert.equal(tecnico.headers["x-robots-tag"],"noindex, nofollow");
  const grants=await db.query(`select has_function_privilege('anon','public.ed_servico_diretorio_pagina(text,text,text)','execute') anon,
    has_function_privilege('authenticated','public.ed_servico_midia_publica(text,text,text)','execute') autenticado,
    has_function_privilege('service_role','public.ed_servico_diretorio_pagina(text,text,text)','execute') servico`);
  assert.deepEqual(grants.rows[0],{anon:false,autenticado:false,servico:true});
  const midia=slot+"?ed_publica=1&ed_rota=/midia/vila-ensaio/loja-1/"+chaveMidia;
  const foto=await pedir(vila,midia);
  assert.equal(foto.headers["content-type"],"image/webp");
  assert.deepEqual(foto.body,h.bytes);
  assert.equal((await pedir(outra,midia)).code,404);
  assert.equal((await pedir(vila,midia.replace("/loja-1/","/loja-2/"))).code,404);
  await chrome(h);
  await db.query("update ed_privado.publicacoes set estado='despublicada' where empresa_id=$1",[lojaCafe]);
  assert.equal((await pedir(vila,midia)).code,404);
  assert.doesNotMatch((await pedir(vila,"/")).body,/Café do Bosque/);
  assert.equal((await pedir(vila,"/?cursor="+cursor)).code,400);
  await db.query("insert into painel_privado.central_suspensoes values($1,'suspensa',1)",[id(77)]);
  assert.equal((await pedir(outra,"/")).code,404);
  await db.query("update ed_privado.rollout set ed_publica=false where cidade_id=$1",[id(41)]);
  assert.equal((await pedir(vila,"/")).code,404);
  for(let i=0;i<60;i++) assert.equal((await pedir(baseHost,"/",{ip:"127.0.0.9"})).code,200);
  const quota=await pedir(baseHost,"/",{ip:"127.0.0.9"});
  assert.equal(quota.code,429);
  assert.equal(quota.headers["retry-after"],"60");
  assert.deepEqual((await pedir(hostCo,slot+"?id="+lojaCafe+"&v="+chaveMidia)).body,h.bytes);
  for(const [tipo,entrada] of [["1","cardapio"],["retirada","retirada"]]){
    const leg=await pedir(hostCo,slot+"?manifesto="+tipo+"&loja=co-loja-1");
    assert.equal(leg.code,200);
    assert.equal(JSON.parse(leg.body).start_url,"/"+entrada+".html?loja=co-loja-1");
  }
  console.log("PASS rollout, paginação, busca, headers, projeção pública, caminhos, mídia, 429 e fotos/manifestos do CO");
});
