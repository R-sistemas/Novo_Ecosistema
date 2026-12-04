import { readFileSync } from "node:fs";

const arquivo = new URL("../pwa/worker.js", import.meta.url);
export const tagsPwa = '<link rel="manifest" href="/ed.webmanifest">' +
  '<link rel="apple-touch-icon" href="/estacao-delivery/assets/ed-192.png">' +
  '<script type="module" src="/estacao-delivery/interface/pwa-raiz.mjs"></script>';

export async function responderPwa(req, res, rota, ed, env, erro) {
  if (rota.alias || env.ED_PWA !== "1" || !await ed.pwa() ||
      Object.keys(req.query ?? {}).some(k => k !== "ed_publica" && k !== "ed_rota")) return erro(404);
  const worker = rota.modo === "worker";
  res.setHeader("Content-Type", worker ? "text/javascript; charset=utf-8" : "application/manifest+json; charset=utf-8");
  res.setHeader("X-Robots-Tag", "noindex");
  if (req.method === "HEAD") return res.status(200).end();
  if (worker) return res.status(200).send(readFileSync(arquivo, "utf8"));
  return res.status(200).send(JSON.stringify({
    id: "/", start_url: "/", scope: "/", name: "Estação Delivery", short_name: "Estação Delivery",
    lang: "pt-BR", display: "standalone", theme_color: "#175d2d", background_color: "#f4f6f2",
    icons: [192, 512].map(tamanho => ({ src: "/estacao-delivery/assets/ed-" + tamanho + ".png",
      sizes: tamanho + "x" + tamanho, type: "image/png", purpose: "any" }))
  }));
}
