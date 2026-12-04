import { caminhoLoja } from "../regras/rota-publica.mjs";
import { urlCidade } from "../regras/projecao-publica.mjs";
import { html } from "./publica.mjs";

export async function responderIndexacao(req, res, rota, ed, env, erro) {
  if (env.ED_SEO !== "1") return erro(404);
  if (Object.keys(req.query ?? {}).some(k => k !== "ed_publica" && k !== "ed_rota")) return erro(400);
  const dados = rota.alias ? await ed.indexacao(rota.alias, null) : { raiz: true };
  if (!dados) return erro(404);
  const origem = rota.alias ? urlCidade(rota.alias, rota.dominio) : rota.raiz;
  const xml = rota.modo === "sitemap";
  res.setHeader("Content-Type", (xml ? "application/xml" : "text/plain") + "; charset=utf-8");
  if (req.method === "HEAD") return res.status(200).end();
  if (!xml) return res.status(200).send("User-agent: *\nAllow: /\nSitemap: " + origem + "sitemap.xml\n");
  const urls = [origem, ...(dados.caminhos ?? []).filter(caminhoLoja).slice(0,49_999).map(path => new URL(path, origem).href)];
  return res.status(200).send('<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    urls.map(url => "<url><loc>" + html(url) + "</loc></url>").join("") + "</urlset>");
}
