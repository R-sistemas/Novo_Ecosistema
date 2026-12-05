import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import slot from "../api/foto-cardapio.mjs";
import { iniciarBanco, id } from "./estacao-delivery-ca-ambiente.mjs";

export const baseHost = "estacao-teste.invalid";
export const vila = "vila-ensaio." + baseHost;
export const outra = "outra-vila." + baseHost;
export const hostCo = "co-teste.invalid";
export const chaveMidia = "a".repeat(32);
export const lojaCafe = id(51);

function parametros(texto) {
  const query = Object.create(null);
  for (const [chave, valor] of new URLSearchParams(texto))
    query[chave] = Object.hasOwn(query, chave) ? [].concat(query[chave], valor) : valor;
  return query;
}

export async function montar4A() {
  const db = await iniciarBanco();
  const bytes = await sharp({ create: { width: 48, height: 48, channels: 3, background: "#72a27d" } }).webp().toBuffer();
  const alvoMidia = lojaCafe + "/" + chaveMidia + ".webp";
  const campos = [
    ...Array.from({ length: 26 }, (_, i) => [id(51 + i), id(41), "loja-" + (i + 1), i === 0 ? "Café do Bosque" : "Loja Fictícia " + (i + 1)]),
    [id(77), id(42), "outra-loja", "Café da Serra"]
  ];
  for (const [cidade, ibge, nome, alias] of [[id(41),5222005,"Vila Ensaio","vila-ensaio"],[id(42),5220603,"Outra Vila","outra-vila"],[id(43),5215306,"Vila Vazia","vila-vazia"]]) {
    await db.query("insert into ed_privado.cidades(id,municipio_ibge,uf,nome_exibicao,estado) values($1,$2,'GO',$3,'habilitada')", [cidade,ibge,nome]);
    await db.query("insert into ed_privado.aliases_cidade(alias,cidade_id,estado) values($1,$2,'canonico')", [alias,cidade]);
    await db.query("insert into ed_privado.rollout(cidade_id,ed_publica) values($1,false)", [cidade]);
  }
  for (const [empresa,cidade,slug,nome] of campos) {
    await db.query("insert into public.empresas(id,nome,cardapio_slug) values($1,$2,$3)",[empresa,nome,"co-"+slug]);
    await db.query("insert into ed_privado.estabelecimentos(empresa_id,cidade_id,slug_publico) values($1,$2,$3)",[empresa,cidade,slug]);
    if (empresa===lojaCafe) {
      await db.query("insert into storage.objects values('ed-rascunhos',$1)", [alvoMidia]);
      await db.query("insert into ed_privado.midias(empresa_id,chave,objeto_privado,mime,verificada_em) values($1,$2,$3,'image/webp',now())",
        [empresa,chaveMidia,alvoMidia]);
    }
    await db.query(`insert into ed_privado.fichas_revisoes(empresa_id,revisao,revisao_vinculo,autor_id,nome,segmento,bairro,foto_chave,endereco_comercial,telefone_comercial)
      values($1,1,1,$2,$3,'Comércio fictício','Centro',$4,'{"logradouro":"DADO PRIVADO"}','+556200000000')`,
      [empresa,id(1),nome,empresa===lojaCafe?chaveMidia:null]);
    await db.query("update ed_privado.fichas_revisoes set estado='enviada' where empresa_id=$1",[empresa]);
    await db.query("select ed_privado.aprovar_ficha($1,1,0,$2)",[empresa,id(1)]);
  }
  await db.query("insert into ed_privado.rollout(empresa_id,ed_publica,ed_agenda) values($1,true,true)",[id(52)]);
  await db.query("insert into ed_privado.agendas(empresa_id,fuso,autor_id) values($1,'America/Sao_Paulo',$2)",[id(52),id(1)]);
  await db.query(`insert into ed_privado.comandos_agenda values($1,'CG','FECHADO',
    tstzrange(now()-interval '1 hour',now()+interval '1 hour','[)'),$2,'Pausa fictícia')`,[id(52),id(1)]);

  Object.assign(process.env,{
    ED_PUBLICA_HOST:baseHost, ED_PUBLICA_CO_URL:"https://"+hostCo+"/cardapio.html",
    ED_PUBLICA_SUPABASE_URL:"https://pg-ed.invalid",ED_PUBLICA_SUPABASE_SERVICE_ROLE_KEY:"fixture-ed",
    ED_PUBLICA_RATE_SECRET:"chave-de-teste-4a-no-ambiente-isolado",ED_PUBLICA_CIDADES_GEO:'{"vila-ensaio":{"latitude":-16.7,"longitude":-48.5}}',
    SUPABASE_URL:"https://pg-co.invalid",SUPABASE_SERVICE_ROLE_KEY:"fixture-co"
  });
  const registro=[];
  const anterior=globalThis.fetch;
  globalThis.fetch=async (url,ops) => {
    const nome=url.pathname.split("/").at(-1);
    registro.push(nome);
    if (url.hostname==="pg-co.invalid") {
      assert.equal(nome,"foto_publica_cardapio");
      assert.equal(ops.headers.Authorization,"Bearer fixture-co");
      return Response.json("data:image/webp;base64,"+bytes.toString("base64"));
    }
    assert.equal(url.hostname,"pg-ed.invalid");
    assert.equal(ops.headers.Authorization,"Bearer fixture-ed");
    if (url.pathname.startsWith("/storage/")) {
      assert.ok(url.pathname.endsWith("/"+alvoMidia));
      return new Response(bytes);
    }
    assert.match(nome,/^ed_servico_(cidades_publicas|diretorio_pagina|midia_publica|limitar_publico|co_canonico|contar|reservar_origem|indexacao|pwa_raiz)$/);
    const dados=Object.values(JSON.parse(ops.body));
    try {
      const r=await db.query("select public."+nome+"("+dados.map((_,i)=>"$"+(i+1)).join(",")+") valor",dados);
      return Response.json(r.rows[0].valor);
    } catch (erro) {
      console.log("RPC fictícia",nome,erro.code,erro.message);
      return Response.json({code:erro.code},{status:400});
    }
  };

  const cfg=JSON.parse(await readFile(new URL("../vercel.json",import.meta.url),"utf8"));
  async function pedir(host,busca,{method="GET",forwarded,ip="127.0.0.1",headers={},body}={}) {
    const [path,search]=busca.split("?",2);
    const query=parametros(search);
    const bloqueio=cfg.routes.find(r=>r.status===400 && r.src && r.has?.[0]?.type==="query"
      && new RegExp(r.src).test(path) && Object.hasOwn(query,r.has[0].key));
    if (bloqueio) return {code:400,headers:bloqueio.headers,body:""};
    for (const r of cfg.routes.filter(r=>r.dest&&(r.has||r.src==="^(/_ed/origem)$"))) {
      const partes=new RegExp(r.src).exec(path);
      if (!partes||(r.has&&!new RegExp(r.has[0].value).test(host))) continue;
      const destino=r.dest.replace("$1",()=>partes[1]);
      Object.assign(query,parametros(destino.split("?",2)[1]));
      break;
    }
    const rsp={code:404,headers:{},body:""};
    if (path!=="/api/foto-cardapio"&&!Object.hasOwn(query,"ed_publica")) return rsp;
    const url=method==="POST" && /^\/_ed\/(?:origem|evento)$/.test(path)
      ? path+"?"+new URLSearchParams(query) : busca;
    await slot({method,url,query,body,headers:{...headers,host,"x-forwarded-host":forwarded},socket:{remoteAddress:ip}},{
      setHeader(k,v){rsp.headers[k.toLowerCase()]=v},status(n){rsp.code=n;return this},end(){},send(b){rsp.body=b}
    });
    return rsp;
  }
  return {db,pedir,registro,bytes, async fechar(){globalThis.fetch=anterior;await db.close();}};
}
