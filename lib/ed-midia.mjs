import { createHash } from "node:crypto";
import { chamarSupabasePainel, uuid } from "./painel-sessao.mjs";
import { validarImagemEd } from "./ed-imagem.mjs";

const chaveValida = /^[a-f0-9]{32}$/;
const rpc = (chamar, nome, dados) => chamar("/rest/v1/rpc/" + nome, {
  method: "POST", body: JSON.stringify(dados)
});

async function autorizado(chamar, empresa, chave) {
  const r = await rpc(chamar, "ed_cg_midia_acesso", { p_empresa: empresa, p_chave: chave });
  const dados = await r.json();
  if (r.ok) return dados;
  const status = { P0002: 404, P0429: 429, "42501": 403, "22023": 400 }[dados?.code] ?? r.status;
  throw Object.assign(new Error("Mídia indisponível para esta loja."), { status });
}

export async function midiaEd(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") return res.status(405).end();
  const authorization = req.headers.authorization;
  if (typeof authorization !== "string" || !/^Bearer \S+$/.test(authorization)) return res.status(401).end();
  const { empresa, chave, imagem } = req.body ?? {};
  if (typeof empresa !== "string" || !uuid.test(empresa) || (chave != null && !chaveValida.test(chave)))
    return res.status(400).json({ erro: "Dados da imagem inválidos." });
  const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: servico } = process.env;
  const chamar = chamarSupabasePainel(authorization);
  if (!url || !servico || !chamar) return res.status(503).json({ erro: "Serviço de imagens indisponível." });
  const headers = { apikey: servico, Authorization: "Bearer " + servico };
  const storage = (objeto, opcoes) => fetch(new URL("/storage/v1/object/" + objeto, url),
    { ...opcoes, signal: AbortSignal.timeout(8000) });
  try {
    const acesso = await autorizado(chamar, empresa, chave ?? null);
    if (chave != null) {
      const esperado = empresa.toLowerCase() + "/" + chave + ".webp";
      if (acesso.objeto !== esperado) return res.status(404).end();
      const r = await storage("authenticated/ed-rascunhos/" + esperado, { headers });
      if (!r.ok) return res.status(r.status === 404 ? 404 : 502).end();
      const bytes = Buffer.from(await r.arrayBuffer());
      if (bytes.length > 400 * 1024) return res.status(502).end();
      return res.status(200).json({ imagem: bytes.toString("base64") });
    }
    let bytes;
    try { bytes = await validarImagemEd(imagem); }
    catch (erro) { return res.status(400).json({ erro: erro.message }); }
    const id = createHash("sha256").update(bytes).digest("hex").slice(0, 32);
    const atual = await autorizado(chamar, empresa, null);
    if (atual.ator !== acesso.ator) return res.status(403).end();
    const envio = await storage("ed-rascunhos/" + empresa.toLowerCase() + "/" + id + ".webp", {
      method: "POST", body: bytes, headers: { ...headers, "Content-Type": "image/webp", "x-upsert": "false" }
    });
    if (!envio.ok) {
      const erro = await envio.json().catch(() => null);
      if (envio.status !== 409 && erro?.error !== "Duplicate" && erro?.code !== "ResourceAlreadyExists")
        return res.status(502).json({ erro: "Falha ao guardar a imagem." });
    }
    const r = await fetch(new URL("/rest/v1/rpc/ed_servico_registrar_midia", url), {
      method: "POST", signal: AbortSignal.timeout(6500),
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ p_empresa: empresa, p_autor: atual.ator, p_chave: id })
    });
    const gravada = await r.json();
    if (!r.ok || gravada !== id) return res.status(gravada?.code === "P0429" ? 429 : 502)
      .json({ erro: "Falha ao registrar a imagem." });
    res.setHeader("Content-Type", "application/json");
    return res.status(200).json({ chave: id, imagem: bytes.toString("base64") });
  } catch (erro) {
    return res.status(erro.status ?? 502).json({ erro: "Mídia indisponível para esta loja." });
  }
}
