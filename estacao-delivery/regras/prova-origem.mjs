import { createHmac, timingSafeEqual } from "node:crypto";

export function configurarProvas(env) {
  const chave = env.ED_ORIGEM_SECRET;
  if (typeof chave !== "string" || chave.length < 32) return null;
  const assinatura = valor => createHmac("sha256", chave).update("ed:4c:" + valor).digest();
  return {
    emitir(dados, minutos) {
      const texto = Buffer.from(JSON.stringify([Date.now() + minutos * 60_000, ...dados])).toString("base64url");
      return texto + "." + assinatura(texto).toString("base64url");
    },
    ler(prova) {
      if (typeof prova !== "string" || !/^[A-Za-z0-9_-]{1,650}\.[A-Za-z0-9_-]{43}$/.test(prova)) return null;
      const [texto, mac] = prova.split(".");
      if (!timingSafeEqual(assinatura(texto), Buffer.from(mac, "base64url"))) return null;
      try {
        const [expira, ...dados] = JSON.parse(Buffer.from(texto, "base64url").toString("utf8"));
        return Number.isSafeInteger(expira) && expira > Date.now() ? dados : null;
      } catch { return null; }
    }
  };
}
