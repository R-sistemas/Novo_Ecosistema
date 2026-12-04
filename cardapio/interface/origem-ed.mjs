import { reservarOrigem } from "../../estacao-delivery/dados/eventos-publicos.mjs";

export function configurarOrigemCo(ctx, menu) {
  if (!ctx.ed) return menu.ed_atribuicao === true
    ? pedido => reservarOrigem({pedido, slug:ctx.p_slug}) : null;
  const direta = document.querySelector('meta[name="ed-prova-co"]')?.content;
  if (!direta) return null;
  const canonical = new URL(ctx.ed.caminho, ctx.ed.base).href;
  const vitrine = history.state?.edVitrine === canonical ? history.state.edProva : null;
  return async pedido => {
    const dados = {pedido, slug:ctx.p_slug, caminho:ctx.ed.caminho};
    if (vitrine && await reservarOrigem({...dados, prova:vitrine}) !== 400) return;
    await reservarOrigem({...dados, prova:direta});
  };
}
