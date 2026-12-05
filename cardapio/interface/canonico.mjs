import { caminhoLoja, aliasPublico, slugLegado } from "../../estacao-delivery/regras/identificadores-publicos.mjs";
import { consultarSuporteEd } from "../dados/pedidos.mjs";

export function lerContextoEd() {
  const bloco = document.getElementById("ed-contexto-co");
  if (!bloco) return null;
  const ctx = JSON.parse(bloco.textContent);
  if (!ctx || Object.keys(ctx).length !== 5 || !aliasPublico(ctx.alias) || !slugLegado(ctx.slug) ||
      !caminhoLoja(ctx.caminho) || !["aberta", "fechada", "acompanhamento"].includes(ctx.estado))
    throw new Error("Cardápio indisponível.");
  const base = new URL(ctx.base);
  const root = base.hostname.slice(ctx.alias.length + 1);
  const principal = base.origin === location.origin && ctx.caminho === location.pathname;
  const caminhoRaiz = root === location.host && "/" + ctx.alias + ctx.caminho === location.pathname;
  if (base.protocol !== "https:" || !base.hostname.startsWith(ctx.alias + ".") || base.href !== base.origin + "/" ||
      (!principal && !caminhoRaiz))
    throw new Error("Cardápio indisponível.");
  const lojas = new URLSearchParams(location.search).getAll("loja");
  if (lojas.length > 1 || lojas.some(loja => loja !== ctx.slug)) throw new Error("Cardápio indisponível.");
  return ctx;
}

export function atualizarUrlPedido(ctx) {
  history.replaceState(ctx.ed ? history.state : null, "", "?" + ctx.parametros);
}

export function prepararAcoesEd(ctx, admiteCompra) {
  if (!ctx.ed) return;
  const grupo = document.getElementById("acoes-ed-co");
  const canonical = new URL(ctx.ed.caminho, ctx.ed.base).href;
  const marcador = /^#origem=vitrine(?:&prova=([A-Za-z0-9_.-]{1,700}))?$/.exec(location.hash);
  if (marcador) {
    history.replaceState({ ...history.state, edVitrine: canonical, edProva: marcador[1] ?? null },
      "", location.pathname + location.search);
  }
  if (history.state?.edVitrine === canonical && !grupo.querySelector("[data-voltar-ed]")) {
    const a = document.createElement("a");
    a.className = "secundario";
    a.dataset.voltarEd = "";
    a.href = ctx.ed.base;
    a.textContent = "Voltar à Estação Delivery";
    grupo.append(a);
  }
  if (admiteCompra && !ctx.p_id && !ctx.p_mesa) {
    const b = document.createElement("button");
    const aviso = document.createElement("p");
    b.type = "button";
    b.className = "secundario";
    b.dataset.compartilharEd = "";
    b.textContent = "Compartilhar cardápio";
    aviso.setAttribute("role", "status");
    b.onclick = async () => {
      try {
        if (navigator.share) await navigator.share({ url: canonical });
        else {
          await navigator.clipboard.writeText(canonical);
          aviso.textContent = "Link copiado.";
        }
      } catch (erro) {
        if (erro.name !== "AbortError") aviso.textContent = canonical;
      }
    };
    grupo.append(b, aviso);
  }
  grupo.hidden = !grupo.children.length;
}

export async function atualizarSuporteEd(ctx, pedido, resumo) {
  if (!ctx.ed) return;
  document.querySelector("[data-compartilhar-ed]")?.remove();
  let link = document.getElementById("ed-suporte-pedido");
  if (resumo.aguardandoPix || pedido.cancelado || pedido.estado === "recusado") { link?.remove(); return; }
  const numero = await consultarSuporteEd(ctx.ed, ctx.p_id).catch(() => null);
  if (typeof numero !== "string" || !/^\+[1-9][0-9]{7,14}$/.test(numero)) { link?.remove(); return; }
  if (!link) {
    link = document.createElement("a");
    link.id = "ed-suporte-pedido";
    link.className = "secundario";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Falar com a loja no WhatsApp";
    document.getElementById("andamento-pedido").append(link);
  }
  link.href = "https://wa.me/" + numero.slice(1) + "?" + new URLSearchParams({text:"Olá! Preciso de ajuda com um pedido."});
}
