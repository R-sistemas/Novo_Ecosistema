import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { ferramentas } from "./estacao-delivery-ca-ambiente.mjs";
import { hostCo, vila } from "./estacao-delivery-4a-fixture.mjs";
import { caminhoCafe, mesaCafe } from "./estacao-delivery-4b-fixture.mjs";
import { pagina, testarEntrega } from "./estacao-delivery-4b-browser.mjs";

export const {chromium}=createRequire(import.meta.url)(join(ferramentas,"catalogo-browser/node_modules/playwright-core"));
export const chrome=()=>chromium.launch({channel:"chrome",headless:true});

async function pedirMesa(p,url) {
  await p.goto(url);
  await p.locator('[aria-label="Adicionar Produto de Ensaio"]').click();
  await p.locator("#ver-pedido").click();
  await p.locator("#cliente").fill("Visitante fictício");
  await p.locator("#enviar-pedido").click();
  await p.locator("#titulo-andamento").waitFor();
  return new URL(p.url()).searchParams.get("pedido");
}

export async function chromeDaFase4C(h,out) {
  const b=await chrome();
  try {
    const {p}=await pagina(b,h,360);
    await p.goto("https://"+vila+"/");
    await p.getByRole("link",{name:"Ver cardápio de Café do Bosque"}).click();
    await p.getByText("Produto de Ensaio",{exact:true}).waitFor();
    assert.equal(new URL(p.url()).hash,"");
    assert.ok(await p.evaluate(()=>history.state.edProva));
    assert.equal(await p.getByRole("link",{name:/WhatsApp/}).count(),0);
    const vitrine=await testarEntrega(p);
    const suporte=new URL(await p.getByRole("link",{name:"Falar com a loja no WhatsApp"}).getAttribute("href"));
    assert.deepEqual([...suporte.searchParams],[["text","Olá! Preciso de ajuda com um pedido."]]);
    assert.ok(!suporte.href.includes(vitrine));
    await p.screenshot({path:join(out,"PEDIDO-VITRINE-360.png")});

    const {p:direto}=await pagina(b,h,1280);
    const link="https://"+vila+caminhoCafe+"?mesa="+mesaCafe;
    const pedidoDireto=await pedirMesa(direto,link+"#origem=vitrine");
    assert.equal(await direto.evaluate(()=>history.state?.edProva??null),null);
    await direto.screenshot({path:join(out,"PEDIDO-DIRETO-1280.png")});
    const {p:legado}=await pagina(b,h,1280);
    const pedidoLegado=await pedirMesa(legado,"https://"+hostCo+"/cardapio.html?loja=co-loja-1&mesa="+mesaCafe);
    assert.ok(vitrine && pedidoDireto && pedidoLegado);
    console.log("PASS Chrome 360/1280: clique real, entrega, origem direta com fragmento sem prova, QR legado e WhatsApp");
    return {vitrine,direto:pedidoDireto,legado:pedidoLegado};
  } finally { await b.close(); }
}
