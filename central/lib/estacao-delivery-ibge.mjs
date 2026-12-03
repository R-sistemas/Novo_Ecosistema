const origem = "https://servicodados.ibge.gov.br/api/v1/localidades/";
const codigoIbge = /^[1-9]\d{6}$/;

async function consultar(caminho) {
  const resposta = await fetch(new URL(caminho, origem), {
    signal: AbortSignal.timeout(6500), redirect: "error", cache: "no-store",
    headers: { Accept: "application/json" }
  });
  if (resposta.status === 404) return null;
  if (!resposta.ok) throw new Error("IBGE indisponível");
  return resposta.json();
}

export async function municipioIbge(codigo) {
  if (!codigoIbge.test(String(codigo))) return null;
  const municipio = await consultar("municipios/" + codigo);
  if (municipio?.id !== Number(codigo) || typeof municipio.nome !== "string") return null;
  const prefixo = Math.trunc(Number(codigo) / 100000);
  const uf = await consultar("estados/" + prefixo);
  if (uf?.id !== prefixo || !/^[A-Z]{2}$/.test(uf.sigla)) throw new Error("UF indisponível no IBGE");
  return { ibge: municipio.id, uf: uf.sigla, nome_ibge: municipio.nome };
}
