const dominioEd = "estacaodelivery.com.br";
const slot = "/api/foto-cardapio";
const especiais = { "/_ed/evento": "evento", "/_ed/origem": "origem", "/robots.txt": "robots", "/sitemap.xml": "sitemap", "/_ed/capa.png": "capa", "/ed.webmanifest": "manifesto", "/ed-sw.js": "worker" };
const parametros = new Set(["q", "cursor", "ed_publica", "ed_rota"]);
const aliasDns = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const reservados = new Set([
  "www", "api", "_ed", "assets", "static", "cardapio", "cardapio.html", "admin", "admin-loja",
  "central", "preview", "homologacao", ".well-known", "estacao-delivery", "vendor", "pdv",
  "kds", "monitor", "retirada", "android", "checkout-entrega", "equipe", "lib", "supabase", "tests"
]);

export const chaveMidia = /^[a-f0-9]{32}$/;
export const aliasPublico = valor => typeof valor === "string" && aliasDns.test(valor) && !reservados.has(valor) && !/^([0-9]+|xn--.*)$/.test(valor);
export const slugLegado = valor => typeof valor === "string" && valor.length <= 160 && slug.test(valor);
export function caminhoLoja(valor) {
  if (typeof valor !== "string" || !valor.startsWith("/")) return false;
  const partes = valor.slice(1).split("/");
  return partes.length <= 2 && partes.every(parte => aliasDns.test(parte));
}

function dominioConfigurado(valor) {
  if (valor === undefined || valor === dominioEd) return dominioEd;
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.invalid$/.test(valor) ? valor : null;
}

function hostPublico(host, encaminhado, dominio) {
  if (typeof host !== "string" || host.length > 127 || !/^[a-z0-9.-]+$/.test(host) ||
      (encaminhado !== undefined && encaminhado !== host)) return null;
  if (host === dominio) return { host, alias: null };
  if (!host.endsWith("." + dominio)) return null;
  const alias = host.slice(0, -dominio.length - 1);
  return aliasPublico(alias) ? { host, alias } : null;
}

export function resolverRotaPublica(req, hostConfigurado, urlLegada) {
  const dominio = dominioConfigurado(hostConfigurado);
  if (!dominio) return null;
  let host = hostPublico(req.headers?.host, req.headers?.["x-forwarded-host"], dominio);
  if (typeof req.url !== "string" || req.url.length > 2400) return null;
  const original = req.url.split("?", 1)[0];
  const encaminhada = req.query?.ed_rota;
  const path = original === slot ? encaminhada : original;
  if (!host && path === "/_ed/origem" && typeof urlLegada === "string") {
    const legado = URL.parse(urlLegada);
    if (legado?.protocol === "https:" && req.headers?.host === legado.host &&
        [undefined, legado.host].includes(req.headers?.["x-forwarded-host"]))
      host = { host: legado.host, alias: null, legado: true };
  }
  if (!host || (original !== slot && encaminhada !== undefined && encaminhada !== original)) return null;
  if (Object.hasOwn(especiais, path)) return { ...host, dominio, raiz: "https://" + dominio + "/", modo: especiais[path] };
  if (
      typeof path !== "string" || path.length > 425 || !/^\/[a-z0-9/-]*$/.test(path) || path.includes("//")) return null;
  const rota = { ...host, dominio, raiz: "https://" + dominio + "/" };
  if (path === "/") return { ...rota, modo: host.alias ? "diretorio" : "seletor" };
  if (original === slot && path.startsWith("/midia/")) {
    const [, , alias, ...partes] = path.split("/");
    const chave = partes.pop();
    const caminho = "/" + partes.join("/");
    if (aliasPublico(alias) && (!host.alias || host.alias === alias) &&
        chaveMidia.test(chave ?? "") && caminhoLoja(caminho)) {
      return { ...rota, alias, modo: "midia", chave, caminho };
    }
    return null;
  }
  if (host.alias) {
    const primeiro = path.split("/")[1];
    return caminhoLoja(path) && !reservados.has(primeiro)
      ? { ...rota, modo: "cardapio", caminho: path } : null;
  }
  const [alias, ...loja] = path.slice(1).split("/");
  if (!aliasPublico(alias)) return null;
  if (loja.length === 0 || (loja.length === 1 && loja[0] === "")) return { ...rota, alias, modo: "diretorio" };
  const caminho = "/" + loja.join("/");
  return caminhoLoja(caminho) && !reservados.has(loja[0])
    ? { ...rota, alias, modo: "cardapio", caminho } : null;
}

export function lerBusca(query = {}) {
  if (Object.keys(query).some(nome => !parametros.has(nome))) return null;
  const { q, cursor } = query;
  if ((q !== undefined && (typeof q !== "string" || q.length > 100 || /[\u0000-\u001f\u007f]/.test(q))) ||
      (cursor !== undefined && (typeof cursor !== "string" || !/^[a-zA-Z0-9_-]{1,384}$/.test(cursor)))) return null;
  return { consulta: q?.trim().normalize("NFC") ?? "", cursor: cursor ?? null, noindex: q !== undefined || cursor !== undefined };
}
