import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { conectarEdPublica } from "../dados/publico.mjs";
import { lerBusca, resolverRotaPublica } from "../regras/rota-publica.mjs";
import { projetarCidades, projetarDiretorio } from "../regras/projecao-publica.mjs";
import { renderizarEstacao } from "./publica.mjs";
import { lerOperacaoCo, responderCo } from "./co-http.mjs";

import { configurarProvas } from "../regras/prova-origem.mjs";
import { responderPostEd } from "./eventos-http.mjs";
import { responderIndexacao } from "./indexacao-http.mjs";
import { responderPwa, tagsPwa } from "./pwa-http.mjs";

const csp = "default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
const ambiente = process.env;

function chaveOrigem(req) {
  const ip = ambiente.VERCEL === "1" ? req.headers["x-vercel-forwarded-for"] : req.socket?.remoteAddress;
  const segredo = ambiente.ED_PUBLICA_RATE_SECRET;
  if (typeof ip !== "string" || !isIP(ip) || !segredo || segredo.length < 32)
    throw new Error("Controle de acesso ED indisponível");
  const dia = new Date().toISOString().slice(0, 10);
  return createHmac("sha256", segredo).update(dia + "|" + ip.toLowerCase()).digest("hex");
}

function html(req, res, status, dados) {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  const urlTecnica = req.url?.split("?", 1)[0] === "/api/foto-cardapio";
  if (status !== 200 || dados.noindex || urlTecnica) res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (dados.modo === "seletor") res.setHeader("Permissions-Policy", "geolocation=(self), camera=(), microphone=(), payment=()");
  return req.method === "HEAD" ? res.status(status).end() : res.status(status).send(renderizarEstacao(dados));
}

export async function servirDiretorioEd(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", csp);
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "geolocation=(), camera=(), microphone=(), payment=()");
  const rota = resolverRotaPublica(req, ambiente.ED_PUBLICA_HOST, ambiente.ED_PUBLICA_CO_URL);
  const erro = (codigo, modo = "404") => html(req, res, codigo, { modo, raiz: rota?.raiz ?? "https://estacaodelivery.com.br/" });
  if (!rota || req.query?.ed_publica !== "1") return erro(404);
  const post = rota.modo === "evento" || rota.modo === "origem";
  if (!post && req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return erro(405);
  }
  const cardapio = rota.modo === "cardapio";
  const parametros = cardapio ? lerOperacaoCo(req.query) : lerBusca(req.query);
  if (!parametros || (rota.modo !== "diretorio" && parametros.noindex)) return erro(400);
  try {
    const ed = conectarEdPublica(ambiente);
    if (post) return await responderPostEd(req, res, rota, ed, rota.modo, ambiente, () => chaveOrigem(req));
    if (await ed.limitar(chaveOrigem(req), rota.modo === "midia" ? "midia" : "pagina") !== true) {
      res.setHeader("Retry-After", "60");
      return erro(429, "indisponivel");
    }
    if (rota.modo === "sitemap" || rota.modo === "robots") return await responderIndexacao(req, res, rota, ed, ambiente, erro);
    if (rota.modo === "capa") return await (await import("./capa-http.mjs")).responderCapa(req, res, rota, ed, ambiente, erro);
    if (rota.modo === "worker" || rota.modo === "manifesto") return await responderPwa(req, res, rota, ed, ambiente, erro);
    if (cardapio) return await responderCo(req, res, ed, rota, parametros, ambiente, erro);
    if (rota.modo === "midia") {
      const imagem = await ed.midia(rota.alias, rota.caminho, rota.chave);
      if (!imagem) return erro(404);
      res.setHeader("Content-Type", "image/webp");
      res.setHeader("Content-Length", String(imagem.length));
      return req.method === "HEAD" ? res.status(200).end() : res.status(200).send(imagem);
    }
    if (rota.modo === "seletor") {
      const cidades = projetarCidades(await ed.cidades(), rota, ambiente.ED_PUBLICA_CIDADES_GEO);
      const provas = ambiente.ED_METRICAS === "1" && configurarProvas(ambiente);
      if (provas) for (const cidade of cidades) cidade.prova = provas.emitir(["seletor", cidade.alias], 60);
      const pwa = ambiente.ED_PWA === "1" && await ed.pwa() ? tagsPwa : "";
      if (pwa) res.setHeader("X-ED-PWA", "1");
      return html(req, res, 200, { modo: "seletor", raiz: rota.raiz, canonical: rota.raiz, cidades,
        pwa, seo: ambiente.ED_SEO === "1" });
    }
    const dados = await ed.diretorio(rota.alias, parametros.consulta, parametros.cursor);
    if (!dados) return erro(404);
    const diretorio = projetarDiretorio(dados, rota, parametros, ambiente.ED_PUBLICA_CO_URL);
    const evento = ambiente.ED_METRICAS === "1" && rota.host !== rota.dominio;
    const provas = ambiente.ED_METRICAS === "1" && configurarProvas(ambiente);
    for (const loja of diretorio.lojas) {
      loja.evento = evento;
      if (provas && loja.url.endsWith("#origem=vitrine"))
        loja.url += "&prova=" + provas.emitir(["vitrine", rota.alias, loja.caminho, loja.slug], 90);
    }
    return html(req, res, 200, { ...diretorio, modo: "diretorio", raiz: rota.raiz, evento,
      seo: ambiente.ED_SEO === "1" });
  } catch (falha) {
    if (falha.cursorInvalido) return erro(400);
    res.setHeader("Retry-After", "60");
    return erro(503, "indisponivel");
  }
}
