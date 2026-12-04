import { abrirImagemWebp, converterWebp, erroDecodificacao, limiteWebp } from "./imagem-webp.mjs";

export async function validarImagemEd(base64) {
  const { imagem } = await abrirImagemWebp(base64, 2 * 1024 * 1024, "Arquivo inválido ou superior a 2 MB.");
  try {
    const convertido = await converterWebp(imagem);
    if (convertido.length > limiteWebp) throw new Error("Imagem acima do tamanho de saída.");
    return convertido;
  } catch {
    throw new Error(erroDecodificacao);
  }
}
