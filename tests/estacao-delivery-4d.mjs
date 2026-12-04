import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { test } from "node:test";
import { join } from "node:path";
import sharp from "sharp";
import { validarImagemEd } from "../lib/ed-imagem.mjs";
import { id, projeto } from "./estacao-delivery-ca-ambiente.mjs";
import { vila, lojaCafe, hostCo } from "./estacao-delivery-4a-fixture.mjs";
import { caminhoCafe, montar4B, produto } from "./estacao-delivery-4b-fixture.mjs";
import { pagina } from "./estacao-delivery-4b-browser.mjs";
import { chrome } from "./estacao-delivery-4c-browser.mjs";
import { gerarFotos, ligarCatalogo, fotoUri, gestorFoto } from "./estacao-delivery-4d-fixture.mjs";

const out=join(projeto,"_arquivo_morto/painel-evidencia-historico/vitrine-estacao-delivery/FASE4D-IMAGENS");
const qs=empresa=>"/api/painel-catalogo?empresa_id="+empresa;
async function abrirAdmin(browser,h,catalogo,fotos) {
  const {p}=await pagina(browser,h,1280);
  await p.route("https://eyqxxlcmxlilgogxdcoq.supabase.co/**",async r=>{
    const {pathname}=new URL(r.request().url());
    if(pathname==="/auth/v1/token")return r.fulfill({json:{user:{id:gestorFoto},access_token:"gestor",refresh_token:"fixture",expires_in:3600}});
    if(pathname==="/rest/v1/membros")return r.fulfill({json:[{empresas:{id:lojaCafe,nome:"Café Fictício"}}]});
    assert.equal(pathname,"/rest/v1/rpc/loja_licenca_resumo");
    return r.fulfill({body:"null",contentType:"application/json"});
  });
  await p.route(/\/api\/painel-(sessao|catalogo)\?/,async r=>{
    const req=r.request(), motor=await catalogo.requisitar(req.url(),req.method(),req.postDataJSON());
    return r.fulfill({status:motor.code,headers:motor.headers,json:motor.body});
  });
  await p.goto("https://"+hostCo+"/admin-loja.html?empresa_id="+lojaCafe);
  await p.getByLabel("E-mail",{exact:true}).fill("gestor@example.invalid");
  await p.getByLabel("Senha",{exact:true}).fill("senha-do-ensaio");
  await p.getByRole("button",{name:"Entrar"}).click();
  await p.getByRole("button",{name:"Editar Produto de Ensaio"}).click();
  const arquivo=p.locator("#editor input[name=foto]");
  await arquivo.setInputFiles({name:"invalida.png",mimeType:"image/png",buffer:Buffer.from("não é uma imagem")});
  await p.getByRole("button",{name:"Salvar produto"}).click();
  await p.locator("#editor [role=alert]").getByText("Envie uma imagem JPEG, PNG ou WebP.").waitFor();
  await p.screenshot({path:join(out,"ERRO-UPLOAD-1280.png")});
  await arquivo.setInputFiles({name:"valida.jpg",mimeType:"image/jpeg",buffer:fotos.jpeg});
  await p.getByRole("button",{name:"Salvar produto"}).click();
  await p.getByText("Produto atualizado.",{exact:true}).waitFor();
  await p.close();
}

async function medirVitrine(browser,h,nome,bytes) {
  for(const [width,url] of [[360,"https://"+vila+caminhoCafe],[1280,"https://"+hostCo+"/cardapio.html?loja=co-loja-1"]]){
    const {p}=await pagina(browser,h,width);
    if(width===360){
      await p.goto("https://"+vila+"/");
      await p.getByRole("link",{name:"Ver cardápio de Café do Bosque"}).click();
    }else await p.goto(url);
    const seletor=p.getByRole("button",{name:"Ver detalhes de "+nome});
    const foto=seletor.locator("img");
    await foto.scrollIntoViewIfNeeded();
    assert.ok(await foto.evaluate(async img=>{await img.decode();return img.naturalWidth>0;}));
    assert.equal(await foto.getAttribute("loading"),"lazy");
    assert.equal(await foto.getAttribute("decoding"),"async");
    const grid=await foto.boundingBox();
    assert.ok(grid.width<=165&&grid.height<=165);
    await p.screenshot({path:join(out,"VITRINE-"+width+".png")});
    const src=await foto.getAttribute("src");
    await seletor.click();
    const detalhe=p.locator("#detalhe-foto img");
    await p.waitForFunction(()=>document.querySelector("#detalhe-foto img")?.naturalWidth>0);
    const modal=await detalhe.boundingBox();
    assert.ok(modal.width>grid.width&&modal.height<=265);
    assert.equal(await detalhe.getAttribute("src"),src);
    await p.screenshot({path:join(out,"DETALHE-"+width+".png")});
    console.log("CHROME "+width+"px grid "+Math.round(grid.width)+"x"+Math.round(grid.height)+
      " detalhe "+Math.round(modal.width)+"x"+Math.round(modal.height)+" mesmos "+bytes+" bytes");
    await p.close();
  }
}

test("fotos do CO pelo admin, Postgres e GET público, com a mesma conversão-base da ED",async t=>{
  const h=await montar4B();
  t.after(()=>h.fechar());
  const catalogo=await ligarCatalogo(h);
  const fotos=await gerarFotos();
  const b=await chrome();
  t.after(()=>b.close());
  await mkdir(out,{recursive:true});
  await h.publicar();
  const {db}=h;
  const versao=async pid=>(await db.query("select md5(foto_cardapio) versao from public.produtos where id=$1",[pid])).rows[0].versao;
  const pedirFoto=async (pid,v,host=vila)=>h.pedir(host,"/api/foto-cardapio?id="+pid+"&v="+v);
  const salvar=(foto,pid=produto,empresa=lojaCafe,token="gestor")=>catalogo.requisitar(qs(empresa),"POST",
    {produto_id:pid,dados:{foto_cardapio:foto}},token);
  await db.query("update public.produtos set foto_cardapio=$1 where id=$2",[fotoUri("webp",fotos.antiga),produto]);
  const velha=await versao(produto);
  const leituraVelha=await pedirFoto(produto,velha,hostCo);
  assert.equal(leituraVelha.code,200);
  assert.equal(leituraVelha.headers["content-type"],"image/webp");
  assert.deepEqual(leituraVelha.body,fotos.antiga);
  const {p:legado}=await pagina(b,h,360);
  await legado.goto("https://"+hostCo+"/cardapio.html?loja=co-loja-1");
  const exibida=legado.getByRole("button",{name:"Ver detalhes de Produto de Ensaio"}).locator("img");
  assert.equal(await exibida.evaluate(async img=>{await img.decode();return img.naturalWidth;}),640);
  await legado.close();
  const semFoto=await catalogo.requisitar(qs(lojaCafe),"POST",{produto_id:produto,dados:{descricao:"Edição sem foto"}});
  assert.equal(semFoto.code,200);
  const gravacoesAntes=catalogo.chamadas.filter(chamada=>chamada==="painel_gravar_produto").length;
  assert.equal(await versao(produto),velha);
  console.log("LEGADO "+fotos.antiga.length+" bytes preservados e servidos sem recodificação");

  assert.equal((await salvar(fotoUri("png",fotos.png),produto,id(77))).code,403);
  assert.equal((await salvar(fotoUri("png",fotos.png),produto,lojaCafe,null)).code,401);
  assert.equal((await salvar(fotoUri("png",Buffer.alloc(3*1024*1024+1)))).code,422);
  const muitoDetalhada=await salvar(fotoUri("png",fotos.ruido));
  assert.equal(muitoDetalhada.code,422);
  assert.match(muitoDetalhada.body.erro,/reduzir a foto a 60 KB/);
  assert.equal(await versao(produto),velha);
  const invalida=await salvar(fotoUri("jpeg",Buffer.from([255,216,255,0,1])));
  assert.match(invalida.body.erro,/corrompida/);
  assert.equal(invalida.code,422);
  assert.equal(catalogo.chamadas.filter(chamada=>chamada==="painel_gravar_produto").length,gravacoesAntes);

  await abrirAdmin(b,h,catalogo,fotos);
  const vJpeg=await versao(produto);
  assert.notEqual(vJpeg,velha);
  assert.equal((await pedirFoto(produto,velha)).code,404);
  const jpeg=await pedirFoto(produto,vJpeg);
  const gravarCriacao=tipo=>catalogo.requisitar(qs(lojaCafe),"POST",{dados:{
    codigo:"F-"+tipo,nome:"Foto "+tipo.toUpperCase(),preco_centavos:1100,foto_cardapio:fotoUri(tipo,fotos[tipo])
  }});
  const amostras={jpeg};
  for(const tipo of ["png","webp"]){
    const criado=await gravarCriacao(tipo);
    assert.equal(criado.code,200);
    amostras[tipo]=await pedirFoto(criado.body,await versao(criado.body));
  }
  for(const [tipo,r] of Object.entries(amostras)){
    assert.ok(fotos[tipo].length>2*1024*1024);
    assert.equal(r.code,200);
    assert.equal(r.headers["content-type"],"image/webp");
    assert.match(r.headers["cache-control"],/max-age=/);
    assert.ok(r.body.length<=60_000);
    const m=await sharp(r.body).metadata();
    assert.equal(m.format,"webp");
    assert.ok(Math.max(m.width,m.height)<=1280);
    assert.equal(m.exif,undefined);
    if(tipo==="jpeg")assert.ok(m.height>m.width);
    console.log("FOTO "+tipo.toUpperCase()+" "+fotos[tipo].length+" -> "+r.body.length+" bytes HTTP "+m.width+"x"+m.height);
  }
  await medirVitrine(b,h,"Produto de Ensaio",jpeg.body.length);

  assert.equal((await salvar(fotoUri("webp",fotos.pequena))).code,200);
  const leve=await pedirFoto(produto,await versao(produto));
  assert.deepEqual(await sharp(leve.body).raw().toBuffer(),await sharp(fotos.pequena).raw().toBuffer());
  assert.equal((await sharp(leve.body).metadata()).width,96);
  console.log("LEVE "+fotos.pequena.length+" -> "+leve.body.length+" bytes; pixels idênticos");
  const ultimo=await versao(produto);
  assert.equal((await salvar(null)).code,200);
  assert.equal((await pedirFoto(produto,ultimo)).code,404);
  assert.equal(await versao(produto),null);
  const ref=await sharp(fotos.pequena).rotate().resize(1280,1280,{fit:"inside",withoutEnlargement:true}).webp({quality:78}).toBuffer();
  assert.deepEqual(await validarImagemEd(fotos.pequena.toString("base64")),ref);
  await assert.rejects(validarImagemEd(fotos.png.toString("base64")),/2 MB/);
  console.log("PASS isolamento, formatos, EXIF, teto, rejeição no editor, remoção, legado e pipeline ED");
});
