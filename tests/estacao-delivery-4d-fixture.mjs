import assert from "node:assert/strict";
import sharp from "sharp";
import catalogo from "../api/cadastrar-operador.mjs";
import { id } from "./estacao-delivery-ca-ambiente.mjs";
import { lojaCafe, hostCo } from "./estacao-delivery-4a-fixture.mjs";

export const gestorFoto=id(3);
export const fotoUri=(tipo,b)=>"data:image/"+tipo+";base64,"+b.toString("base64");

function pixels(width,height,variacao,ruido) {
  const dados=Buffer.alloc(width*height*3);
  let estado=412803;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    estado^=estado<<13;estado^=estado>>>17;estado^=estado<<5;
    const cor=((x>>8)+(y>>8))%3, i=(y*width+x)*3;
    for(let c=0;c<3;c++){
      const detalhe=(estado>>>(8*c))&variacao;
      dados[i+c]=ruido?detalhe:(cor===c?140:70)+detalhe;
    }
  }
  return sharp(dados,{raw:{width,height,channels:3}});
}

export async function gerarFotos(){
  const pequena=await sharp({create:{width:96,height:64,channels:3,background:"#d58031"}}).webp({lossless:true}).toBuffer();
  const antiga=await sharp({create:{width:640,height:640,channels:3,background:"#6f8971"}}).webp({quality:82}).toBuffer();
  return {
    jpeg:await pixels(1590,1480,127).withMetadata({orientation:6}).jpeg({quality:100}).toBuffer(),
    png:await pixels(1200,1200,15).png().toBuffer(),
    webp:await pixels(1370,1370,15).webp({lossless:true}).toBuffer(),
    ruido:await pixels(980,900,255,true).png().toBuffer(), pequena, antiga
  };
}

export async function ligarCatalogo(h) {
  await h.db.query("insert into public.membros values($1,$2,'gestor')",[lojaCafe,gestorFoto]);
  process.env.SUPABASE_ANON_KEY="publica-ficticia-4d";
  process.env.SUPABASE_SERVICE_ROLE_KEY="servico-ficticio-4d";
  const upstream=globalThis.fetch;
  const chamadas=[];
  const rotas=new Set(["painel_contexto_sessao","painel_contexto_operacional","painel_listar_produtos","painel_gravar_produto"]);
  globalThis.fetch=async(input,init)=>{
    const u=new URL(input);
    if(u.hostname!=="pg-ed.invalid")return upstream(input,init);
    const cred=new Headers(init.headers).get("Authorization");
    if(cred==="Bearer servico-ficticio-4d"){
      assert.equal(u.pathname,"/rest/v1/rpc/foto_publica_cardapio");
      const {p_produto,p_versao}=JSON.parse(init.body);
      return Response.json((await h.db.query("select public.foto_publica_cardapio($1,$2) as foto",[p_produto,p_versao])).rows[0].foto);
    }
    if(!["Bearer gestor","Bearer outro"].includes(cred))return upstream(input,init);
    const usuario=cred==="Bearer gestor"?gestorFoto:id(2);
    if(u.pathname==="/auth/v1/user")return Response.json({id:usuario});
    const nome=u.pathname.split("/").at(-1);
    assert.ok(rotas.has(nome),nome);
    chamadas.push(nome);
    const parametros=Object.values(JSON.parse(init.body));
    try {
      const retorno=await h.db.transaction(async tx=>{
        await tx.exec("set local role authenticated");
        await tx.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:usuario,role:"authenticated",aal:"aal2"})]);
        const sql="select public."+nome+"("+parametros.map((_,i)=>"$"+(i+1)).join(",")+") as retorno";
        return (await tx.query(sql,parametros.map(v=>v&&typeof v==="object"?JSON.stringify(v):v))).rows[0].retorno;
      });
      return Response.json(retorno);
    } catch(erro) {
      const status={"42501":403,PT404:404,"22023":400,"23505":409,"23514":400}[erro.code];
      if(!status)throw erro;
      return Response.json({code:erro.code},{status});
    }
  };
  return {
    chamadas,
    async requisitar(url,method="GET",body,token="gestor") {
      const u=new URL(url,"https://"+hostCo);
      const query=Object.fromEntries(u.searchParams);
      if(u.pathname==="/api/painel-sessao")query.painel_sessao="1";
      else if(u.pathname==="/api/painel-catalogo")query.painel_catalogo="1";
      else throw Error("Fora do painel de ensaio");
      const r={headers:{},code:500,body:null};
      await catalogo({method,query,body,headers:token?{authorization:"Bearer "+token}:{}},{
        setHeader(k,v){r.headers[k]=v;},status(s){r.code=s;return this;},json(b){r.body=b;},end(){}
      });
      return r;
    }
  };
}
