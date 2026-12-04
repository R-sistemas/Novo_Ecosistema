export const arteEd = "/estacao-delivery/assets/capa-ed.png";
export const descricaoCidade = cidade => "O comércio de " + cidade + " em um só lugar. Shopping virtual com entrega.";

export function tagsSociais(dados, escapar) {
  const meta = (atributo, nome, valor) => '<meta ' + atributo + '="' + nome + '" content="' + escapar(valor) + '">';
  return [
    meta("property","og:type","website"), meta("property","og:title",dados.titulo),
    meta("property","og:description",dados.descricao), meta("property","og:url",dados.canonical),
    meta("property","og:image",dados.imagem), meta("name","twitter:card","summary_large_image"),
    meta("name","twitter:title",dados.titulo), meta("name","twitter:description",dados.descricao),
    meta("name","twitter:image",dados.imagem)
  ].join("\n");
}
