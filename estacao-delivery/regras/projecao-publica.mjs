import { aliasPublico, chaveMidia, caminhoLoja, slugLegado } from "./rota-publica.mjs";

export const urlCidade = (alias, dominio) => "https://" + alias + "." + dominio + "/";

function coordenadasConfiguradas(config) {
  if (typeof config !== "string" || config.length > 20000) return {};
  try {
    const pontos = JSON.parse(config);
    return pontos && typeof pontos === "object" && !Array.isArray(pontos) ? pontos : {};
  } catch { return {}; }
}

export function projetarCidades(lista, rota, geo) {
  const pontos = coordenadasConfiguradas(geo);
  return lista.filter(item => aliasPublico(item?.alias) && typeof item.nome === "string").map(({ alias, nome }) => {
    const ponto = pontos[alias];
    const valido = Number.isFinite(ponto?.latitude) && Math.abs(ponto.latitude) <= 90 &&
      Number.isFinite(ponto?.longitude) && Math.abs(ponto.longitude) <= 180;
    return { alias, nome, url: urlCidade(alias, rota.dominio),
      ...(valido && { latitude: ponto.latitude, longitude: ponto.longitude }) };
  });
}

export function projetarDiretorio(dados, rota, busca, urlCo) {
  const { alias, nome } = dados.cidade;
  if (alias !== rota.alias || typeof nome !== "string") throw new Error("Cidade ED divergente");
  const co = new URL(urlCo);
  if (co.protocol !== "https:" || co.username || co.password || co.pathname !== "/cardapio.html" || co.search || co.hash)
    throw new Error("Origem do CO inválida");
  const cidade = { alias, nome, url: urlCidade(alias, rota.dominio) };
  const midia = (item, chave) => typeof chave === "string" && chaveMidia.test(chave)
    ? "/api/foto-cardapio?" + new URLSearchParams({ ed_publica: "1", ed_rota: "/midia/" + alias + item.caminho + "/" + chave })
    : null;
  const lojas = dados.lojas.slice(0, 24).filter(item => caminhoLoja(item.caminho) && slugLegado(item.slug_co)).map(item => {
    co.searchParams.set("loja", item.slug_co);
    return {
      nome: item.nome, segmento: item.segmento, bairro: item.bairro,
      status: item.estado === "aberta" ? "aberta" : "fechada",
      foto: midia(item, item.foto), logo: midia(item, item.logo), url: co.href
    };
  });
  const atual = rota.host === rota.dominio ? "/" + alias + "/" : "/";
  const params = new URLSearchParams();
  if (busca.consulta) params.set("q", busca.consulta);
  if (dados.proximo_cursor) params.set("cursor", dados.proximo_cursor);
  return { ...busca, cidade: { ...cidade, url: atual }, canonical: cidade.url, lojas,
    proxima: dados.proximo_cursor ? atual + "?" + params : null };
}
