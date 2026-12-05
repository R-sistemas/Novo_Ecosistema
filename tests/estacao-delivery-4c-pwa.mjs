import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { id } from "./estacao-delivery-ca-ambiente.mjs";
import { baseHost } from "./estacao-delivery-4a-fixture.mjs";
import { chromium } from "./estacao-delivery-4c-browser.mjs";

const tipos={".css":"text/css",".mjs":"text/javascript",".html":"text/html",".png":"image/png"};
const dinamicas=new Set(["/","/ed-sw.js","/ed.webmanifest"]);

async function aguardarCidadeOffline(page,esperada) {
  for(let tentativa=0;tentativa<40;tentativa++){
    const nome=await page.evaluate(async()=> {
      const resposta=await fetch("/estacao-delivery/pwa/snapshot-local");
      return resposta.ok ? (await resposta.json()).nome : null;
    });
    if(nome===esperada) return;
    await esperar(100);
  }
  assert.fail("Snapshot indisponível para "+esperada);
}

export async function conferirPwa4C(h,out) {
  let versao=2;
  let redeDisponivel=true;
  const servidor=createServer(async (req,res)=>{
    try {
      if (!redeDisponivel) { req.socket.destroy(); return; }
      const url=new URL(req.url,"http://127.0.0.1");
      if(dinamicas.has(url.pathname)){
        const {code,headers,body}=await h.pedir(baseHost,url.pathname,{method:req.method,ip:"127.0.0.24"});
        res.writeHead(code,headers);
        return res.end(url.pathname==="/ed-sw.js"?body.replace(/ed-raiz-v\d+/, "ed-raiz-v"+versao):body);
      }
      const mime=tipos[extname(url.pathname)];
      if(!mime||url.pathname.includes("..")){res.writeHead(404).end();return;}
      const arquivo=await readFile(new URL(".."+url.pathname,import.meta.url));
      res.writeHead(200,{"Content-Type":mime,"Cache-Control":"no-store"}).end(arquivo);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(r=>servidor.listen(0,"127.0.0.1",r));
  const ctx=await chromium.launchPersistentContext("",{channel:"chrome",headless:true,viewport:{width:360,height:830},isMobile:true,hasTouch:true});
  try {
    const origem="http://127.0.0.1:"+servidor.address().port;
    const page=ctx.pages()[0] ?? await ctx.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(origem+"/estacao-delivery/pwa/offline.html");
    await page.evaluate(async()=> {
      const cache=await caches.open("ed-raiz-v1");
      await cache.put("/estacao-delivery/pwa/snapshot-local",Response.json({nome:"Cidade anterior",consultado:Date.now()}));
    });
    await page.goto(origem+"/#trocar");
    await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==="activated");
    await aguardarCidadeOffline(page,"Cidade anterior");
    const cdp=await ctx.newCDPSession(page);
    const manifest=await cdp.send("Page.getAppManifest");
    assert.ok(manifest.url.endsWith("/ed.webmanifest"));
    const dados=JSON.parse(manifest.data);
    assert.deepEqual([dados.id,dados.start_url,dados.scope,dados.name],["/","/","/","Estação Delivery"]);
    const install=await cdp.send("Page.getInstallabilityErrors");
    assert.deepEqual(install.installabilityErrors,[]);
    await page.evaluate(()=>document.addEventListener("click",e=>{
      if(e.target.closest("a[data-cidade]")) e.preventDefault();
    },true));
    await page.getByRole("link",{name:"Vila Ensaio"}).click();
    await aguardarCidadeOffline(page,"Vila Ensaio");
    const controladorAnterior=await page.evaluateHandle(()=>navigator.serviceWorker.controller);
    versao=3;
    await page.evaluate(async()=> (await navigator.serviceWorker.ready).update());
    await page.waitForFunction(anterior=> {
      const atual=navigator.serviceWorker.controller;
      return atual && atual!==anterior && atual.state==="activated";
    },controladorAnterior);
    await controladorAnterior.dispose();
    const cachesAtivos=await page.evaluate(()=>caches.keys());
    assert.ok(cachesAtivos.includes("ed-raiz-v3") && !cachesAtivos.includes("ed-raiz-v2"));

    const arquivos=await page.evaluate(async()=> (await (await caches.open("ed-raiz-v3")).keys()).map(r=>new URL(r.url).pathname));
    assert.deepEqual(arquivos.sort(),["/cardapio.css","/estacao-delivery/assets/ed-192.png",
      "/estacao-delivery/pwa/offline.html","/estacao-delivery/pwa/offline.mjs"]);
    const cidadeCache=await page.evaluate(async()=> (await (await caches.open("ed-cidade-offline-v1")).keys())
      .map(r=>new URL(r.url).pathname));
    assert.deepEqual(cidadeCache,["/estacao-delivery/pwa/snapshot-local"]);
    redeDisponivel=false;
    await ctx.setOffline(true);
    const offline=await page.reload();
    assert.equal(offline.fromServiceWorker(),true);
    await page.getByText("Desatualizado",{exact:true}).waitFor();
    await page.getByText("Vila Ensaio",{exact:true}).waitFor();
    assert.equal(await page.locator("a[data-cidade]").count(),0);
    await page.screenshot({path:join(out,"PWA-OFFLINE-360.png")});
    await page.evaluate(async()=> {
      const cache=await caches.open("ed-cidade-offline-v1");
      await cache.put("/estacao-delivery/pwa/snapshot-local",Response.json({nome:"Expirada",consultado:Date.now()-86400001}));
    });
    await page.reload();
    await page.getByText("Você está sem conexão",{exact:true}).waitFor();
    assert.equal(await page.locator("#ed-ultima-cidade").isVisible(),false);
    await h.db.query("update ed_privado.rollout set ed_publica=false where cidade_id=$1",[id(42)]);
    redeDisponivel=true;
    await ctx.setOffline(false);
    await page.evaluate(()=>dispatchEvent(new Event("online")));
    await page.getByRole("heading",{name:"Escolha sua cidade"}).waitFor();
    assert.equal(await page.getByRole("link",{name:"Outra Vila"}).count(),0);
    await page.screenshot({path:join(out,"PWA-ONLINE-360.png")});
    await h.db.query("update ed_privado.rollout set ed_publica=true where cidade_id=$1",[id(42)]);
    const app={manifestId:origem+"/"};
    let instalado=false;
    try {
      await cdp.send("PWA.install",{...app,installUrlOrBundleUrl:origem+"/"});
      instalado=true;
      const estado=await cdp.send("PWA.getOsAppState",app);
      assert.equal(estado.badgeCount,0);
      console.log("PASS instalação da PWA no perfil descartável do Chrome");
    } catch(erro) {
      if (instalado) throw erro;
      console.log("Instalação nativa indisponível no Chrome automatizado:",erro.message);
    } finally {
      if (instalado) await cdp.send("PWA.uninstall",app);
    }
    console.log("PASS Chrome mobile: manifesto instalável, SW v2→v3, cache allowlist, snapshot com selo e revalidação online");
  } finally {
    await ctx.close();
    await new Promise(r=>servidor.close(r));
  }
}
