const aliasDns = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const reservados = new Set([
  "www", "api", "_ed", "assets", "static", "cardapio", "cardapio.html", "admin", "admin-loja",
  "central", "preview", "homologacao", ".well-known", "estacao-delivery", "vendor", "pdv",
  "kds", "monitor", "retirada", "android", "checkout-entrega", "equipe", "lib", "supabase", "tests"
]);

export const aliasPublico = valor => typeof valor === "string" && aliasDns.test(valor) && !caminhoReservado(valor) && !/^([0-9]+|xn--.*)$/.test(valor);
export const slugLegado = valor => typeof valor === "string" && valor.length <= 160 && slug.test(valor);
export function caminhoLoja(valor) {
  if (typeof valor !== "string" || !valor.startsWith("/")) return false;
  const partes = valor.slice(1).split("/");
  return partes.length <= 2 && partes.every(parte => aliasDns.test(parte));
}

export const caminhoReservado = segmento => reservados.has(segmento);
