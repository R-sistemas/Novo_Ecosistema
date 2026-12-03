import sharp from "sharp";

const maxEntrada = 2 * 1024 * 1024;
const maxSaida = 400 * 1024;
const tipos = {
  jpeg: b => b[0] === 255 && b[1] === 216 && b[2] === 255,
  png: b => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  webp: b => b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP"
};

export async function validarImagemEd(base64) {
  if (typeof base64 !== "string" || base64.length > Math.ceil(maxEntrada / 3) * 4 ||
      base64.length % 4 !== 0 || /[^a-z0-9+/=]/i.test(base64)) throw new Error("Arquivo inválido ou superior a 2 MB.");
  const recebido = Buffer.from(base64, "base64");
  if (recebido.length > maxEntrada || recebido.toString("base64") !== base64)
    throw new Error("Arquivo inválido ou superior a 2 MB.");
  const tipo = Object.keys(tipos).find(formato => tipos[formato](recebido));
  if (!tipo) throw new Error("Envie uma imagem JPEG, PNG ou WebP.");
  const imagem = sharp(recebido, { limitInputPixels: 12_000_000, failOn: "warning" });
  try {
    const meta = await imagem.metadata();
    if (meta.format !== tipo || (meta.pages ?? 1) !== 1 || !meta.width || !meta.height)
      throw new Error("Formato ou dimensões incompatíveis.");
    // O Sharp remove os metadados por padrão. rotate() aplica a orientação antes disso.
    const convertido = await imagem.rotate().resize(1280, 1280, {
      fit: "inside", withoutEnlargement: true
    }).webp({ quality: 78 }).toBuffer();
    if (convertido.length > maxSaida) throw new Error("Imagem acima do tamanho de saída.");
    return convertido;
  } catch {
    throw new Error("Imagem incompatível, corrompida ou acima do limite.");
  }
}
