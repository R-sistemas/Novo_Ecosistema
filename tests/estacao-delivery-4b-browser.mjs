import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { ferramentas, projeto, id } from "./estacao-delivery-ca-ambiente.mjs";
import { baseHost, vila, outra, hostCo } from "./estacao-delivery-4a-fixture.mjs";
import { caminhoCafe, mesaCafe, mesaOutra, enderecoRetirada, codigoPix } from "./estacao-delivery-4b-fixture.mjs";

const { chromium }=createRequire(import.meta.url)(join(ferramentas,"catalogo-browser/node_modules/playwright-core"));
const destino=process.env.ED_TEST_EVIDENCIA ?? join(projeto,"_arquivo_morto/painel-evidencia-historico/vitrine-estacao-delivery/FASE4B-CO-CANONICO");
const co="https://"+vila+caminhoCafe;
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWQAAAABJRU5ErkJggg==","base64");
const mime={".html":"text/html",".mjs":"text/javascript",".js":"text/javascript",".css":"text/css",".png":"image/png",".svg":"image/svg+xml"};
const configVercel=JSON.parse(await readFile(new URL("../vercel.json",import.meta.url),"utf8"));
const bloqueios=configVercel.routes.filter(regra=>regra.status===404 && regra.src && !regra.has && !regra.dest)
  .map(regra=>new RegExp(regra.src,regra.caseSensitive ? "" : "i"));
const permitidas=new Set(["ver_cardapio","acompanhar_pedido","opcoes_mp_cardapio","metodos_checkout_publico",
  "pagamento_na_entrega_disponivel","pix_online_disponivel","enviar_pedido","ed_checkout_retirada","ed_enviar_retirada","ed_co_suporte_pedido"]);

export async function pagina(browser,h,width) {
  const p=await browser.newPage({viewport:{width,height:860},serviceWorkers:"block"});
  p.setDefaultTimeout(9000);
  const rpc=[];
  await p.route("**/*",async r=>{
    try {
      const u=new URL(r.request().url());
      if(u.hostname==="tile.openstreetmap.org")return await r.fulfill({contentType:"image/png",body:png});
      if(["pg-ed.invalid","eyqxxlcmxlilgogxdcoq.supabase.co"].includes(u.hostname)){
        const nome=u.pathname.split("/").at(-1), dados=r.request().postDataJSON() ?? {};
        assert.ok(u.pathname.startsWith("/rest/v1/rpc/")&&permitidas.has(nome),nome);
        rpc.push({nome,dados});
        return await r.fulfill({json:await h.rpc(nome,dados),headers:{"access-control-allow-origin":"*"}});
      }
      if(![baseHost,vila,outra,hostCo].includes(u.hostname))return await r.abort();
      if(["/api/cotar-frete","/api/checkout-pix-mercado-pago-quiosque","/api/checkout-pix-mercado-pago-teste"].includes(u.pathname)){
        const {code,headers,body}=await h.checkout(u.pathname,r.request().postDataJSON());
        return await r.fulfill({status:code,headers,json:body});
      }
      const caminho=u.pathname, tipo=mime[extname(caminho)];
      if(bloqueios.some(regra=>regra.test(caminho)))return await r.fulfill({status:404});
      if(tipo&&caminho.startsWith("/")&&!caminho.startsWith("/_ed/")&&!caminho.includes("..")){
        const corpo=await readFile(new URL(".."+caminho,import.meta.url)).catch(()=>null);
        if(corpo)return await r.fulfill({body:corpo,contentType:tipo});
      }
      const pedido=r.request(), post=pedido.method()==="POST";
      const {code,headers,body}=await h.pedir(u.hostname,caminho+u.search,{ip:"127.0.0.8",method:pedido.method(),
        ...(post&&{body:pedido.postData(),headers:pedido.headers()})});
      if(!p.isClosed())await r.fulfill({status:code,headers,body});
    } catch(e) {
      if(!p.isClosed())throw e;
    }
  });
  return {p,rpc};
}

async function encomendar(p) {
  await p.locator('[aria-label="Adicionar Produto de Ensaio"]').click();
  await p.locator("#ver-pedido").click();
}

export async function testarEntrega(p, pelaVitrine = true) {
  await encomendar(p);
  assert.equal(await p.getByText(enderecoRetirada,{exact:false}).count(),0);
  await p.locator('[name="nome"]').fill("Consumidor do ensaio");
  await p.locator('[name="telefone"]').fill("+55 62 99999-9999");
  await p.locator(".leaflet-container").click({position:{x:120,y:95}});
  await p.locator("#enviar-pedido").click();
  await p.locator('[data-metodo="cash"]').click();
  await p.locator("#enviar-pedido").click();
  await p.locator("#titulo-andamento").waitFor();
  await p.getByRole("link",{name:"Falar com a loja no WhatsApp"}).waitFor();
  assert.equal(new URL(p.url()).pathname,caminhoCafe);
  assert.equal(new URL(p.url()).searchParams.get("loja"),null);
  if (pelaVitrine) await p.getByRole("link",{name:"Voltar à Estação Delivery"}).waitFor();
  return new URL(p.url()).searchParams.get("pedido");
}

export async function conferirChrome4B(h) {
  const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
  await mkdir(destino,{recursive:true});
  try {
    const {p,rpc}=await pagina(browser,h,360);
    await p.addInitScript(()=>Object.defineProperty(navigator,"share",{configurable:true,
      value:async ({url})=>{window.urlCompartilhada=url;}}));
    await p.goto("https://"+vila+"/");
    await p.getByRole("link",{name:"Ver cardápio de Café do Bosque"}).click();
    await p.getByText("Produto de Ensaio",{exact:true}).waitFor();
    await p.waitForURL(co);
    assert.equal(await p.locator("#contexto-cardapio").isVisible(),false);
    assert.equal(await p.getByRole("link",{name:/WhatsApp/}).count(),0);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.equal(await p.locator('link[rel="canonical"]').getAttribute("href"),co);
    assert.equal(await p.locator('link[rel="manifest"]').count(),0);
    assert.deepEqual(rpc.find(x=>x.nome==="ver_cardapio")?.dados,{p_slug:"co-loja-1"});
    assert.equal(await p.evaluate(()=>history.state.edVitrine),co);
    const compartilhar=p.getByRole("button",{name:"Compartilhar cardápio"});
    const botao=await compartilhar.boundingBox();
    assert.ok(botao && botao.x+botao.width<=360);
    await compartilhar.click();
    assert.equal(await p.evaluate(()=>window.urlCompartilhada),co);
    await p.screenshot({path:join(destino,"CO-CANONICO-360.png")});
    const entrega=await testarEntrega(p);
    await p.screenshot({path:join(destino,"ACOMPANHAMENTO-360.png")});

    const {p:desk}=await pagina(browser,h,1280);
    await desk.goto(co);
    await desk.getByText("Produto de Ensaio",{exact:true}).waitFor();
    assert.equal(await desk.getByRole("link",{name:"Voltar à Estação Delivery"}).count(),0);
    assert.ok(await desk.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await desk.screenshot({path:join(destino,"CO-CANONICO-1280.png")});
    await encomendar(desk);
    await desk.getByRole("button",{name:"Retirar no local",exact:true}).click();
    await desk.getByText(enderecoRetirada,{exact:false}).waitFor();
    await desk.locator('.ed-checkout-retirada input[name="cliente"]').fill("Retirada do ensaio");
    await desk.getByRole("button",{name:"Confirmar retirada"}).click();
    await desk.locator("#endereco-retirada-confirmado").waitFor();
    const retirada=new URL(desk.url()).searchParams.get("pedido");
    await desk.screenshot({path:join(destino,"RETIRADA-1280.png")});

    await desk.goto(co+"?mesa="+mesaCafe+"#origem=vitrine");
    await desk.locator("#contexto-cardapio").getByText("Pedido na mesa").waitFor();
    assert.equal(new URL(desk.url()).searchParams.get("mesa"),mesaCafe);
    assert.equal(new URL(desk.url()).hash,"");
    await encomendar(desk);
    await desk.locator("#cliente").fill("Mesa de ensaio");
    await desk.locator("#enviar-pedido").click();
    await desk.locator("#titulo-andamento").waitFor();
    const mesa=new URL(desk.url()).searchParams.get("pedido");
    await desk.goto(co+"?mesa="+mesaCafe);
    await desk.locator("#titulo-andamento").waitFor();
    assert.equal(new URL(desk.url()).searchParams.get("pedido"),mesa);

    await desk.goto("https://"+hostCo+"/cardapio.html?loja=co-loja-1");
    await desk.getByText("Produto de Ensaio",{exact:true}).waitFor();
    assert.equal(await desk.locator("#ed-contexto-co").count(),0);
    assert.equal(await desk.locator('link[rel="manifest"]').count(),1);
    await desk.goto("https://"+outra+"/outra-loja");
    await desk.getByText("Produto da Outra Cidade",{exact:true}).waitFor();
    assert.equal(await desk.getByText("Produto de Ensaio",{exact:true}).count(),0);
    await desk.goto("https://"+outra+"/outra-loja?mesa="+mesaOutra+"&pix=mercado-pago");
    await desk.locator('[aria-label="Adicionar Produto da Outra Cidade"]').click();
    await desk.locator("#ver-pedido").click();
    await desk.locator("#cliente").fill("Pix fictício");
    await desk.locator("#opcao-pix-mesa").click();
    await desk.locator("#enviar-pedido").click();
    await desk.getByRole("heading",{name:"Pix Sandbox"}).waitFor();
    assert.equal(await desk.locator("#pix-codigo").inputValue(),codigoPix);
    const pagamentos=await h.db.query("select empresa_id,ambiente,meio,valor_centavos,cobranca_id from public.pagamentos_online");
    assert.equal(pagamentos.rows.length,1);
    const [pix]=pagamentos.rows;
    assert.deepEqual([pix.empresa_id,pix.ambiente,pix.meio,Number(pix.valor_centavos)],[id(77),"sandbox","pix",1300]);
    assert.match(pix.cobranca_id,/^ORDTST4B/);
    await h.db.query("update ed_privado.comandos_agenda set modo='FECHADO' where empresa_id=$1",[id(51)]);
    await desk.goto(co);
    await desk.getByText("Produto de Ensaio",{exact:true}).waitFor();
    await desk.getByText("Loja fechada para novos pedidos.",{exact:true}).waitFor();
    assert.equal(await desk.getByRole("button",{name:"Compartilhar cardápio"}).count(),0);
    assert.equal(await desk.locator('[aria-label="Adicionar Produto de Ensaio"]').count(),0);
    await desk.screenshot({path:join(destino,"CO-FECHADO-1280.png")});
    console.log("PASS Chrome 360/1280: diretório, compartilhamento, histórico, entrega, retirada, QR, Pix sandbox simulado, outro tenant, CO fechado e CO legado");
    return {entrega,retirada,mesa};
  } finally { await browser.close(); }
}
