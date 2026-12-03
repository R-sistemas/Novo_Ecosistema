import { erroApi, supabase, uuid } from "./supabase.mjs";

export async function carregarImagemPrevia(res, dados, tipo) {
  if (!["logo", "foto"].includes(tipo) || !uuid.test(dados.empresa ?? "") || !/^[a-f0-9]{32}$/.test(dados[tipo] ?? ""))
    return erroApi(res, 404);
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!chave) return erroApi(res, 503);
  const objeto = dados.empresa + "/" + dados[tipo] + ".webp";
  const r = await supabase("/storage/v1/object/authenticated/ed-rascunhos/" + objeto, {
    token: "Bearer " + chave, apikey: chave
  });
  if (!r.ok) return erroApi(res, r.status === 404 ? 404 : 502);
  const bytes = Buffer.from(await r.arrayBuffer());
  if (bytes.length > 400 * 1024 || bytes.toString("ascii", 8, 12) !== "WEBP") return erroApi(res, 502);
  return res.status(200).json({ imagem: bytes.toString("base64") });
}
