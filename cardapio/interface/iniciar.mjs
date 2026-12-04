import { criarContexto } from "../regras/contexto.mjs";
import { consultarCardapio, consultarOpcoesMP } from "../dados/pedidos.mjs";
import { aplicarTema } from "../../tema-cardapio.mjs";
import { montarVitrine } from "../../vitrine-cardapio.mjs";
import { iniciarCheckoutEntrega } from "../../checkout-entrega.mjs";
import { configurarAcompanhamento } from "./acompanhamento.mjs";
import { configurarPix } from "./pix.mjs";
import { configurarFrete } from "./frete.mjs";
import { configurarPagamento } from "./pagamento.mjs";
import { configurarEnvio } from "./envio.mjs";
import { mostrarDestinoPedido } from "./rolagem-pedido.mjs";
import { opcoesRecebimento } from "../../estacao-delivery/regras/recebimento.mjs";
import { enderecoRetirada } from "../../estacao-delivery/dados/checkout.mjs";
import { mostrarEnderecoConfirmado } from "../../estacao-delivery/interface/checkout-retirada.mjs";
import { atualizarUrlPedido, lerContextoEd, prepararAcoesEd } from "./canonico.mjs";
import { configurarOrigemCo } from "./origem-ed.mjs";
const el = id => document.getElementById(id);

export function iniciarCardapio() {
  let ed;
  try { ed = lerContextoEd(); }
  catch { el("mensagem").textContent = "Cardápio indisponível."; return; }
  const ctx = criarContexto(location.search, {}, ed);
  prepararAcoesEd(ctx, false);
  configurarAcompanhamento(ctx);
  configurarPix(ctx);
  el("acompanhar").onclick = () => ctx.executarComFeedback(ctx.acompanhar);
  ctx.executarComFeedback(async () => {
    if (!ctx.p_slug) throw new Error("Abra o link do cardápio do estabelecimento.");
    const menu = await consultarCardapio({ p_slug: ctx.p_slug });
    if (!menu) throw new Error("Cardápio indisponível.");
    Object.assign(ctx, criarContexto(location.search, menu, ed), { ocupado: true });
    ctx.prepararOrigem = configurarOrigemCo(ctx, menu);
    const opcoes = await consultarOpcoesMP(ctx.p_slug).catch(() => null);
    ctx.opcoesMP = typeof opcoes?.pix === "boolean" ? opcoes : null;
    if (ctx.pixTeste && ctx.opcoesMP?.pix) {
      ctx.pixMercadoPagoTeste = true;
      ctx.pixDisponivel = true;
    } else if (!ctx.pixTeste && (ctx.opcoesMP?.pix || ctx.parametros.get("pix") === "mercado-pago")) {
      ctx.pixMercadoPagoQuiosque = true;
      ctx.pixDisponivel = Boolean(ctx.opcoesMP?.pix);
    }
    if (!ctx.pixTeste && ctx.p_id && ctx.parametros.get("cartao") === "credito") ctx.creditoQuiosque = true;
    if (!ed) el("loja").textContent = menu.nome;
    if (ed?.estado !== "acompanhamento") aplicarTema(document.documentElement, menu.cor, menu.fundo);
    const marca = el("marca-loja");
    if (!ed) marca.textContent = menu.nome.split(/\s+/).slice(0, 2).map(p => p[0]).join("").toUpperCase();
    if (!ed && menu.logo) {
      const logo = document.createElement("img");
      logo.src = menu.logo;
      logo.alt = "";
      marca.replaceChildren(logo);
    }
    if (ed?.estado !== "acompanhamento" && menu.agradecimento) el("arte-agradecimento").src = menu.agradecimento;
    if (ctx.p_mesa || (!ed && ctx.entrega)) {
      el("contexto-cardapio").textContent = ctx.p_mesa ? "Pedido na mesa" : "Entrega";
      el("contexto-cardapio").hidden = false;
    }
    const pedidoRetomado = await ctx.retomarPedidoMesa();
    if (ctx.p_id) {
      el("acompanhar").hidden = false;
      if (!ctx.p_mesa && ctx.parametros.get("retirada") === "sim") {
        const endereco = await enderecoRetirada(ctx.p_slug, ctx.p_id).catch(() => null);
        if (endereco) mostrarEnderecoConfirmado(endereco);
        await ctx.acompanhar(pedidoRetomado);
        return;
      }
      if (await ctx.acompanhar(pedidoRetomado) && !ctx.creditoTeste && !ctx.creditoQuiosque) await ctx.mostrarPix({ p_slug: ctx.p_slug, p_id: ctx.p_id, p_itens: [] });
      return;
    }
    if (ed?.estado === "acompanhamento") throw new Error("Estabelecimento indisponível.");
    if (menu.fechado) {
      el("vitrine").hidden = true;
      throw new Error("Loja fechada para novos pedidos.");
    }
    if (ed?.estado === "fechada") {
      ctx.carrinho = montarVitrine(menu.produtos, { compras: false });
      el("vitrine").hidden = false;
      el("mensagem").textContent = "Loja fechada para novos pedidos.";
      return;
    }
    prepararAcoesEd(ctx, ed?.estado === "aberta");
    if (!menu.produtos.length) throw new Error("Nenhum produto disponível.");
    async function confirmarPedido() {
      atualizarUrlPedido(ctx);
      el("pedido").hidden = true;
      el("carrinho-cardapio").close();
      el("vitrine").hidden = true;
      el("barra-cardapio").hidden = true;
      el("acompanhar").hidden = false;
      await ctx.acompanhar();
      mostrarDestinoPedido();
    }
    ctx.carrinho = montarVitrine(menu.produtos);
    const recebimento = opcoesRecebimento(menu.ed_checkout, ctx.p_mesa);
    if (!ctx.p_mesa && (recebimento || menu.oferece_entrega === true || (ctx.entregaTeste && ctx.opcoesMP?.credito))) {
      el("carrinho-cardapio").classList.add("checkout-entrega");
      if (!ed) {
        el("contexto-cardapio").textContent = recebimento?.retirada ? "Entrega e retirada" : "Entrega";
        if (recebimento?.retirada && !recebimento.entrega) el("contexto-cardapio").textContent = "Retirada";
        el("contexto-cardapio").hidden = false;
      }
      await iniciarCheckoutEntrega({
        slug: ctx.p_slug, menu, carrinho: ctx.carrinho, recebimento, prepararOrigem: ctx.prepararOrigem,
        async aoRetirar(id, endereco) {
          ctx.p_id = id;
          ctx.parametros.set("pedido", id);
          ctx.parametros.set("retirada", "sim");
          for (const chave of ["pix", "cartao", "entrega"]) ctx.parametros.delete(chave);
          if (endereco) mostrarEnderecoConfirmado(endereco);
          await confirmarPedido();
        },
        aoPix(dados) {
          if (ctx.pixTeste) ctx.pixMercadoPagoTeste = true;
          else ctx.pixMercadoPagoQuiosque = true;
          return ctx.mostrarPix(dados);
        },
        async aoConfirmar(id, metodo) {
          ctx.p_id = id;
          ctx.parametros.set("pedido", id);
          ctx.parametros.set("entrega", "sim");
          if (metodo === "credito") {
            ctx.creditoTeste = ctx.opcoesMP?.ambiente === "sandbox";
            ctx.creditoQuiosque = !ctx.creditoTeste;
            ctx.parametros.set("cartao", "credito");
            ctx.parametros.delete("pix");
          } else if (metodo === "pix") {
            ctx.parametros.set("pix", "mercado-pago");
            ctx.parametros.delete("cartao");
          }
          await confirmarPedido();
        }
      });
      return;
    }
    configurarFrete(ctx);
    await configurarPagamento(ctx);
    configurarEnvio(ctx);
  });
  setInterval(() => {
    if (ctx.p_id && ctx.acompanhamentoAtivo && !document.hidden) void ctx.executarComFeedback(ctx.acompanhar);
  }, 5000);
}
