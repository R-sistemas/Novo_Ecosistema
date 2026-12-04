import sharp from "sharp";
import { html } from "./publica.mjs";

export function desenhoCapa(nome = "") {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
  <rect width="1200" height="630" fill="#143825"/>
  <path d="M780 630 1200 220v410Z" fill="#1c5938"/>
  <rect x="88" y="94" width="108" height="108" rx="23" fill="#e8f1e8"/>
  <path d="M117 147h50l-6-16h-38zm5 8h40v23h-40zm16 5v18h9v-18z" fill="#175d2d" fill-rule="evenodd"/>
  <text x="88" y="310" font-size="68" font-family="Arial" font-weight="700" fill="#fff">Estação Delivery</text>
  <text x="88" y="388" font-size="${nome.length > 28 ? 32 : 46}" font-family="Arial" fill="#d9ebdc">${html(nome || "Shopping virtual com entrega")}</text>
  </svg>`;
}

export async function responderCapa(req, res, rota, ed, env, erro) {
  if (!rota.alias || env.ED_SEO !== "1" ||
      Object.keys(req.query ?? {}).some(k => k !== "ed_publica" && k !== "ed_rota")) return erro(404);
  const dados = await ed.indexacao(rota.alias, null);
  if (!dados) return erro(404);
  res.setHeader("Content-Type","image/png");
  const imagem = await sharp(Buffer.from(desenhoCapa(dados.cidade))).png().toBuffer();
  res.setHeader("Content-Length",String(imagem.length));
  return req.method === "HEAD" ? res.status(200).end() : res.status(200).send(imagem);
}
