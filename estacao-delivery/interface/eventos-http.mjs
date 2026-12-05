import { aliasPublico, caminhoLoja, slugLegado } from "../regras/rota-publica.mjs";
import { configurarProvas } from "../regras/prova-origem.mjs";

const id = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const campos = (dados, nomes) => Object.keys(dados).length === nomes.length &&
  nomes.every(nome => Object.hasOwn(dados, nome));

function corpo(req) {
  const tipo = req.headers["content-type"]?.split(";", 1)[0];
  if (tipo !== "application/json" || Number(req.headers["content-length"] ?? 0) > 1600) return null;
  let dados = req.body;
  if (typeof dados === "string") {
    if (dados.length > 1600) return null;
    try { dados = JSON.parse(dados); } catch { return null; }
  }
  if (!dados || Object.getPrototypeOf(dados) !== Object.prototype || JSON.stringify(dados).length > 1600) return null;
  return dados;
}

async function evento(dados, rota, ed, provas) {
  const { tipo, caminho, prova } = dados;
  let alias = rota.alias;
  let nome;
  if (tipo === "pagina_cidade" && alias && campos(dados, ["tipo"])) nome = "visita_cidade";
  else if (tipo === "clique_co" && alias && caminhoLoja(caminho) && !caminho.split("/").some(p => id.test(p)) &&
      campos(dados, ["tipo", "caminho"])) nome = tipo;
  else if (!alias && ["escolha_cidade", "troca_cidade"].includes(tipo) && campos(dados, ["tipo", "prova"])) {
    const alvo = provas?.ler(prova);
    if (alvo?.length !== 2 || alvo[0] !== "seletor" || !aliasPublico(alvo[1])) return 400;
    alias = alvo[1];
    nome = tipo;
  } else return 400;
  return await ed.contar(alias, nome, caminho ?? null, tipo === "clique_co" ? "vitrine" : null) ? 204 : 404;
}

async function reservar(dados, rota, ed, provas) {
  const { pedido, slug, caminho, prova } = dados;
  if (typeof pedido !== "string" || !id.test(pedido) || !slugLegado(slug)) return 400;
  if (rota.legado) {
    if (!campos(dados, ["pedido", "slug"])) return 400;
    return await ed.reservar(pedido, slug, null, null, false) ? 204 : 404;
  }
  if (!caminhoLoja(caminho) || !campos(dados, ["pedido", "slug", "caminho", "prova"])) return 400;
  const selo = provas?.ler(prova);
  if (selo?.length !== 4 || !["vitrine", "direto"].includes(selo[0]) ||
      !aliasPublico(selo[1]) || (rota.alias && selo[1] !== rota.alias) || selo[2] !== caminho || selo[3] !== slug) return 400;
  return await ed.reservar(pedido, slug, selo[1], caminho, selo[0] === "vitrine") ? 204 : 404;
}

export async function responderPostEd(req, res, rota, ed, classe, env, origemQuota) {
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (env.ED_METRICAS !== "1") return res.status(404).end();
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).end(); }
  const internos = new Map([["ed_publica", "1"], ["ed_rota", "/_ed/" + classe]]);
  const consulta = new URL(req.url, "https://" + rota.host).searchParams;
  if (Object.entries(req.query ?? {}).some(([chave, valor]) => internos.get(chave) !== valor) ||
      [...consulta].some(([chave, valor]) => internos.get(chave) !== valor || consulta.getAll(chave).length !== 1) ||
      req.headers.origin !== "https://" + rota.host) return res.status(400).end();
  if (!await ed.limitar(origemQuota(), classe)) { res.setHeader("Retry-After", "60"); return res.status(429).end(); }
  const dados = corpo(req);
  if (!dados) return res.status(400).end();
  const provas = configurarProvas(env);
  const codigo = classe === "evento" ? await evento(dados, rota, ed, provas)
    : provas ? await reservar(dados, rota, ed, provas) : 503;
  if (codigo === 503) res.setHeader("Retry-After", "60");
  return res.status(codigo).end();
}
