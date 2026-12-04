import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { conectarEdPublica } from "../dados/publico.mjs";
import { lerBusca, resolverRotaPublica } from "../regras/rota-publica.mjs";
import { projetarCidades, projetarDiretorio } from "../regras/projecao-publica.mjs";
import { renderizarEstacao } from "./publica.mjs";
import { lerOperacaoCo, responderCo } from "./co-http.mjs";

const csp = "default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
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
  const rota = resolverRotaPublica(req, ambiente.ED_PUBLICA_HOST);
  const erro = (codigo, modo = "404") => html(req, res, codigo, { modo, raiz: rota?.raiz ?? "https://estacaodelivery.com.br/" });
  if (!rota || req.query?.ed_publica !== "1") return erro(404);
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return erro(405);
  }
  const cardapio = rota.modo === "cardapio";
  const parametros = cardapio ? lerOperacaoCo(req.query) : lerBusca(req.query);
  if (!parametros || (rota.modo !== "diretorio" && parametros.noindex)) return erro(400);
  try {
    const ed = conectarEdPublica(ambiente);
    if (await ed.limitar(chaveOrigem(req), rota.modo === "midia" ? "midia" : "pagina") !== true) {
      res.setHeader("Retry-After", "60");
      return erro(429, "indisponivel");
    }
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
      return html(req, res, 200, { modo: "seletor", raiz: rota.raiz, canonical: rota.raiz, cidades });
    }
    const dados = await ed.diretorio(rota.alias, parametros.consulta, parametros.cursor);
    if (!dados) return erro(404);
    const diretorio = projetarDiretorio(dados, rota, parametros, ambiente.ED_PUBLICA_CO_URL);
    return html(req, res, 200, { ...diretorio, modo: "diretorio", raiz: rota.raiz });
  } catch (falha) {
    if (falha.cursorInvalido) return erro(400);
    res.setHeader("Retry-After", "60");
    return erro(503, "indisponivel");
  }
}
