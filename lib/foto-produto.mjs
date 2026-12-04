import { maxFotoProduto, erroFotoProduto } from "../foto-produto-limites.mjs";
import { abrirImagemWebp, converterWebp, erroDecodificacao, limiteWebp } from "./imagem-webp.mjs";

// 60.000 bytes ficam abaixo do limite vigente de 82.000 caracteres da coluna.
const limiteCatalogo = Math.min(60_000, limiteWebp);
const uriWebp = bytes => "data:image/webp;base64," + bytes.toString("base64");

export async function padronizarFotoProduto(foto) {
  const cabecalho = typeof foto === "string" && /^data:image\/(?:png|jpeg|webp);base64,/.exec(foto);
  if (!cabecalho) throw new Error(erroFotoProduto);
  const { imagem, ladoOriginal, tamanhoOriginal } =
    await abrirImagemWebp(foto.slice(cabecalho[0].length), maxFotoProduto, erroFotoProduto);
  try {
    if (ladoOriginal <= 1280 && tamanhoOriginal <= limiteCatalogo) {
      const semPerdas = await converterWebp(imagem, { lossless: true });
      if (semPerdas.length <= limiteCatalogo) return uriWebp(semPerdas);
    }
    const principal = await converterWebp(imagem);
    if (principal.length <= limiteCatalogo) return uriWebp(principal);
    for (const lado of [960, 640, 480]) {
      if (ladoOriginal <= lado) continue;
      const reduzida = await converterWebp(imagem, { lado });
      if (reduzida.length <= limiteCatalogo) return uriWebp(reduzida);
    }
  } catch {
    throw new Error(erroDecodificacao);
  }
  throw new Error("Não foi possível reduzir a foto a 60 KB. Escolha uma imagem menor ou com menos detalhes.");
}
