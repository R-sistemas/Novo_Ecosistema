import { readFileSync } from "node:fs";
import { slugLegado } from "../regras/rota-publica.mjs";
import { urlCidade, urlMidiaPublica } from "../regras/projecao-publica.mjs";
import { html, renderizarEstacao } from "./publica.mjs";
import { arteEd, tagsSociais } from "../regras/cabecalho-publico.mjs";
import { configurarProvas } from "../regras/prova-origem.mjs";

const id = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const tecnicos = new Set(["ed_publica", "ed_rota"]);
const opcoes = { entrega: ["sim", "teste"], pix: ["mercado-pago"], cartao: ["credito"], retirada: ["sim"] };
let modelo;

export function lerOperacaoCo(query) {
  for (const [k, v] of Object.entries(query)) {
    if (tecnicos.has(k)) continue;
    const valido = k === "loja" ? slugLegado(v) : k === "pedido" || k === "mesa"
      ? typeof v === "string" && id.test(v) : Object.hasOwn(opcoes, k) && opcoes[k].includes(v);
    if (!valido) return null;
  }
  return { pedido: query.pedido ?? null, mesa: query.mesa ?? null, loja: query.loja ?? null,
    operacional: Object.keys(query).some(k => k === "pedido" || k === "mesa" || Object.hasOwn(opcoes, k)) };
}

function configuracao(env) {
  const url = new URL(env.SUPABASE_URL);
  const chave = env.ED_PUBLICA_CO_ANON_KEY;
  if (url.protocol !== "https:" || url.origin !== new URL(env.ED_PUBLICA_SUPABASE_URL).origin ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
      typeof chave !== "string" || !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(chave))
    throw new Error("Configuração pública do CO indisponível");
  return { origem: url.origin, chave };
}

function dadosJson(objeto) {
  return JSON.stringify(objeto).replace(/[<>&\u2028\u2029]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}

function renderizarCo(rota, dados, cfg, noindex, seo, prova) {
  modelo ??= readFileSync(new URL("../../cardapio.html", import.meta.url), "utf8");
  const base = urlCidade(rota.alias, rota.dominio);
  const contexto = { slug: dados.slug_co, alias: rota.alias, caminho: rota.caminho, base, estado: dados.estado };
  const canonical = new URL(rota.caminho, base).href;
  const titulo = dados.nome ? dados.nome + (seo ? " | Cardápio em " + seo.cidade : " | Estação Delivery")
    : "Acompanhamento do pedido";
  const arte = urlMidiaPublica(rota.alias, rota.caminho, dados.foto) ?? urlMidiaPublica(rota.alias, rota.caminho, dados.logo);
  const descricao = seo?.descricao?.trim() || "Cardápio de " + dados.nome + " em " + seo?.cidade + ".";
  const imagem = new URL(urlMidiaPublica(rota.alias, rota.caminho, dados.foto) ?? (seo?.cidade ? "/_ed/capa.png" : arteEd), base).href;
  const social = seo ? '<meta name="description" content="' + html(descricao) + '">' +
    tagsSociais({titulo,descricao,canonical,imagem}, html) : "";
  const marca = arte ? `<img src="${html(arte)}" alt="">` : "";
  const meta = `<meta name="supabase-url" content="${html(cfg.origem)}">`;
  return modelo.replace(/\s*<script type="module" src="instalar-pwa\.mjs"><\/script>/, "")
    .replace(/\b(src|href)="(?=[a-z0-9])([^"]+)"/g, (_, attr, caminho) => `${attr}="/${caminho}"`)
    .replace(/(<meta name="supabase-key" content=")[^"]+(")/, (_, antes, depois) => antes + html(cfg.chave) + depois)
    .replace(/<title>[^<]*<\/title>/, () => `<title>${html(titulo)}</title>\n${meta}\n` +
      `<link rel="canonical" href="${html(canonical)}">\n` +
      social + (prova ? '<meta name="ed-prova-co" content="' + html(prova) + '">' : "") +
      (noindex ? '<meta name="robots" content="noindex,nofollow">' : "") +
      `<script id="ed-contexto-co" type="application/json">${dadosJson(contexto)}</script>`)
    .replace('<strong id="loja" class="loja">Cardápio</strong>', () =>
      `<strong id="loja" class="loja">${html(dados.nome ?? "Acompanhar pedido")}</strong>`)
    .replace('id="marca-loja" aria-hidden="true"></span>', () => `id="marca-loja" aria-hidden="true">${marca}</span>`)
    .replace('<main class="limite">', () => '<main class="limite"><div class="linha" id="acoes-ed-co" hidden></div>')
    .replace(/(<p id="mensagem"[^>]*>)<\/p>/, (_, abertura) =>
      abertura + (dados.estado === "fechada" ? "Loja fechada para novos pedidos." : "") + "</p>");
}

const mp = "https://*.mercadopago.com https://*.mercadolibre.com";
function politica(origem) {
  return "default-src 'none'; script-src 'self' https://sdk.mercadopago.com https://www.mercadopago.com; " +
    `connect-src 'self' ${origem} ${mp}; frame-src ${mp}; ` +
    `img-src 'self' data: blob: https://tile.openstreetmap.org ${mp}; style-src 'self'; ` +
    "font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
}

export async function responderCo(req, res, ed, rota, operacao, env, erro) {
  const dados = await ed.cardapio(rota, operacao);
  if (!dados || (operacao.loja && operacao.loja !== dados.slug_co)) return erro(404);
  const somenteEstado = dados.estado === "indisponivel";
  const noindex = somenteEstado || operacao.operacional || (env.ED_SEO === "1" && (operacao.loja || rota.host === rota.dominio)) ||
    req.url.split("?", 1)[0] === "/api/foto-cardapio";
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  if (noindex) res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (somenteEstado) {
    return req.method === "HEAD" ? res.status(200).end() :
      res.status(200).send(renderizarEstacao({ modo: "loja-indisponivel", raiz: rota.raiz, noindex: true,
        canonical: env.ED_SEO === "1" ? new URL(rota.caminho, urlCidade(rota.alias, rota.dominio)).href : undefined }));
  }
  if (!slugLegado(dados.slug_co) || !["aberta", "fechada", "acompanhamento"].includes(dados.estado)) return erro(404);
  const cfg = configuracao(env);
  res.setHeader("Content-Security-Policy", politica(cfg.origem));
  res.setHeader("Permissions-Policy", "geolocation=(self), camera=(), microphone=()");
  const seo = env.ED_SEO === "1" && !operacao.operacional ? await ed.indexacao(rota.alias, rota.caminho) : null;
  const provas = env.ED_METRICAS === "1" && configurarProvas(env);
  const prova = provas && dados.estado === "aberta" && !operacao.pedido && rota.alias
    ? provas.emitir(["direto", rota.alias, rota.caminho, dados.slug_co], 120) : null;
  return req.method === "HEAD" ? res.status(200).end() : res.status(200).send(renderizarCo(rota, dados, cfg, noindex, seo, prova));
}
