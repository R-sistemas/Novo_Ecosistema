import assert from "node:assert/strict";
import { montar4A, lojaCafe } from "./estacao-delivery-4a-fixture.mjs";
import { id } from "./estacao-delivery-ca-ambiente.mjs";
import pixQuiosque from "../api/checkout-pix-mercado-pago-quiosque.mjs";
import pixTeste from "../api/checkout-pix-mercado-pago-teste.mjs";
import { cifrarCredencialMP } from "../lib/cofre-mercado-pago.mjs";

export const caminhoCafe="/centro/loja-1";
export const mesaCafe=id(171);
export const mesaOutra=id(172);
export const outroPedido=id(173);
export const produto=id(140);
const recebedorTeste="100004";
export const codigoPix="PIX-FICTICIO-4B";
export const enderecoRetirada="Rua de Retirada Fictícia 90";

export async function montar4B() {
  const h=await montar4A();
  const {db}=h;
  async function rpc(nome, valores) {
    assert.match(nome,/^[a-z_]+$/);
    const pares=Object.entries(valores);
    const args=pares.map(([k],i)=>{assert.match(k,/^p_[a-z_]+$/);return k+"=>$"+(i+1);}).join(",");
    return (await db.query("select public."+nome+"("+args+") valor",
      pares.map(([,v])=>v!=null&&typeof v==="object"?JSON.stringify(v):v))).rows[0].valor;
  }
  await db.query("update ed_privado.estabelecimentos set setor_slug='centro',revisao_vinculo=revisao_vinculo+1 where empresa_id=$1",[lojaCafe]);
  await db.query(`insert into ed_privado.fichas_revisoes(empresa_id,revisao,revisao_vinculo,autor_id,nome,segmento,bairro,foto_chave,whatsapp_comercial)
    select empresa_id,2,2,autor_id,nome,segmento,bairro,foto_chave,'+556200000000'
    from ed_privado.fichas_revisoes where empresa_id=$1 and revisao=1`,[lojaCafe]);
  await db.query("update ed_privado.fichas_revisoes set estado='enviada' where empresa_id=$1 and revisao=2",[lojaCafe]);
  await db.query("select ed_privado.aprovar_ficha($1,2,1,$2)",[lojaCafe,id(1)]);
  await db.query("update public.empresas set oferece_entrega=true,pagamento_na_entrega=true,mapa_centro_latitude=-16.7,mapa_centro_longitude=-48.5 where id=$1",[lojaCafe]);
  await db.query("insert into ed_privado.rollout(empresa_id,ed_publica,ed_agenda,ed_cg) values($1,true,true,true)",[lojaCafe]);
  await db.query("insert into ed_privado.agendas(empresa_id,fuso,autor_id) values($1,'America/Sao_Paulo',$2)",[lojaCafe,id(1)]);
  await db.query(`insert into ed_privado.comandos_agenda values($1,'CG','ABERTO',
    tstzrange(now()-interval '1 hour',now()+interval '1 hour','[)'),$2,'Abertura fictícia')`,[lojaCafe,id(1)]);
  await db.query("insert into ed_privado.retirada(empresa_id,retirada_habilitada,endereco_validado,validado_em,validado_por) values($1,true,$2,now(),$3)",[lojaCafe,enderecoRetirada,id(1)]);
  await db.query(`insert into public.produtos(id,empresa_id,codigo,nome,preco_centavos,ativo,visivel_cardapio)
    values($1,$2,'A1','Produto de Ensaio',1200,true,true),($3,$4,'B1','Produto da Outra Cidade',1300,true,true)`, [produto,lojaCafe,id(141),id(77)]);
  await db.query("insert into public.mesas_cardapio(token,empresa_id,numero) values($1,$2,21),($3,$4,22)",[mesaCafe,lojaCafe,mesaOutra,id(77)]);
  await rpc("enviar_pedido",{p_slug:"co-outra-loja",p_id:outroPedido,p_cliente:"Comprador fictício",p_mesa:mesaOutra,p_itens:[{produto_id:id(141),quantidade:1}]});
  await db.exec("update ed_privado.rollout set ed_publica=true where cidade_id is not null");
  const publicar=()=>db.query("update ed_privado.rollout set ed_co_canonico=true where cidade_id in ($1,$2) or empresa_id in ($3,$4)",[id(41),id(42),lojaCafe,id(52)]);
  Object.assign(process.env,{SUPABASE_URL:process.env.ED_PUBLICA_SUPABASE_URL,ED_PUBLICA_CO_ANON_KEY:"sb_publishable_fixture4b",
    REMO_API_URL:"https://remo-teste.invalid",REMO_API_KEY:"fixture-frete",
    MP_PEDIDOS_COFRE_V1:Buffer.alloc(32,7).toString("base64url"),MP_PEDIDOS_COFRE_VERSAO:"v1"});
  await db.query("update public.empresas set sandbox_checkout=true where id=$1",[id(77)]);
  const envelope=cifrarCredencialMP({access_token:"token-ficticio-4b",webhook_secret:"assinatura-ficticia-4b"},
    {empresa:id(77),ambiente:"sandbox",recebedor:recebedorTeste});
  await db.query(`insert into painel_privado.credenciais_mp(id,empresa_id,ambiente,recebedor,envelope,chave_publica,estado,revisao)
    values($1,$2,'sandbox',$3,$4,'publica-ficticia-4b','ativa',1)`,[id(175),id(77),recebedorTeste,envelope]);
  await db.query("insert into public.provedores_pagamento(empresa_id,provedor,ambiente,pix_habilitado) values($1,'mercado_pago','sandbox',true) on conflict(empresa_id,provedor,ambiente) do update set pix_habilitado=true",[id(77)]);
  const chamadas=[];
  const upstream=globalThis.fetch;
  globalThis.fetch=async (input,ops)=>{
    const url=new URL(input);
    const headers=new Headers(ops.headers);
    if(url.hostname==="api.mercadopago.com"){
      assert.equal(ops.method,"POST");
      assert.equal(url.pathname,"/v1/orders");
      assert.equal(headers.get("Authorization"),"Bearer token-ficticio-4b");
      const {external_reference,total_amount,payer}=JSON.parse(ops.body);
      assert.equal(total_amount,"13.00");
      assert.equal(payer.first_name,"APRO");
      return Response.json({id:"ORDTST4B"+external_reference.replaceAll("-","").toUpperCase(),external_reference,total_amount,
        collector_id:recebedorTeste,live_mode:false,status:"action_required",
        transactions:{payments:[{payment_method:{id:"pix",qr_code:codigoPix}}]}},{status:201});
    }
    if(url.hostname==="remo-teste.invalid"){
      assert.equal(headers.get("X-API-Key"),"fixture-frete");
      assert.ok(url.pathname.includes(lojaCafe));
      return Response.json({ok:true,fee:"5.00"});
    }
    if(url.hostname==="pg-ed.invalid"&&headers.get("Authorization")==="Bearer fixture-co"){
      if(url.pathname==="/rest/v1/empresas"){
        assert.equal(url.searchParams.get("cardapio_slug"),"eq.co-loja-1");
        return Response.json([{id:lojaCafe,oferece_entrega:true,sandbox_checkout:false}]);
      }
      const nome=url.pathname.split("/").at(-1);
      if(["servico_mp_reserva_pedido","servico_mp_vincular_ordem"].includes(nome)){
        try { return Response.json(await rpc(nome,JSON.parse(ops.body))); }
        catch(e) { return Response.json({code:e.code,message:e.message},{status:400}); }
      }
      if(url.pathname.endsWith("/enviar_pedido_pagamento_na_entrega_com_frete")){
        const params=JSON.parse(ops.body);
        assert.equal(params.p_slug,"co-loja-1");
        chamadas.push(params);
        try { return Response.json(await rpc("enviar_pedido_pagamento_na_entrega_com_frete",params)); }
        catch (e) { return Response.json({code:e.code,message:e.message},{status:400}); }
      }
    }
    return upstream(url,ops);
  };
  async function checkout(caminho,body){
    const out={code:500,headers:{},body:null};
    const cotacao=caminho==="/api/cotar-frete";
    const handler=cotacao||caminho.endsWith("-teste")?pixTeste:pixQuiosque;
    await handler({method:"POST",url:cotacao?"/api/checkout-pix-mercado-pago-teste?cotacao_frete=1":caminho,body}, {
      setHeader(k,v){out.headers[k.toLowerCase()]=v;}, status(code){out.code=code;return this;},json(d){out.body=d;},end(){}
    });
    return out;
  }
  return {...h,rpc,publicar,checkout,chamadas};
}
