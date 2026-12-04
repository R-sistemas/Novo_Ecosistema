import sharp from "sharp";

const tipos = {
  jpeg: b => b[0] === 255 && b[1] === 216 && b[2] === 255,
  png: b => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  webp: b => b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP"
};

export const erroDecodificacao = "Imagem incompatível, corrompida ou acima do limite.";
export const limiteWebp = 400 * 1024;

export async function abrirImagemWebp(base64, maxEntrada, erroEntrada) {
  if (typeof base64 !== "string" || base64.length > Math.ceil(maxEntrada / 3) * 4 ||
      base64.length % 4 !== 0 || /[^a-z0-9+/=]/i.test(base64)) throw new Error(erroEntrada);
  const recebido = Buffer.from(base64, "base64");
  if (recebido.length > maxEntrada || recebido.toString("base64") !== base64) throw new Error(erroEntrada);
  const tipo = Object.keys(tipos).find(formato => tipos[formato](recebido));
  if (!tipo) throw new Error("Envie uma imagem JPEG, PNG ou WebP.");
  const imagem = sharp(recebido, { limitInputPixels: 12_000_000, failOn: "warning" });
  try {
    const meta = await imagem.metadata();
    if (meta.format !== tipo || (meta.pages ?? 1) !== 1 || !meta.width || !meta.height)
      throw new Error("Formato ou dimensões incompatíveis.");
    return { imagem, ladoOriginal: Math.max(meta.width, meta.height), tamanhoOriginal: recebido.length };
  } catch {
    throw new Error(erroDecodificacao);
  }
}

export function converterWebp(imagem, { lado = 1280, qualidade = 78, lossless = false } = {}) {
  // rotate() aplica a orientação EXIF. A saída do Sharp descarta metadados por padrão.
  return imagem.clone().rotate().resize(lado, lado, {
    fit: "inside", withoutEnlargement: true
  }).webp({ quality: qualidade, lossless }).toBuffer();
}
