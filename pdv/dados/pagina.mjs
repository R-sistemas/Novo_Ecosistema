export async function carregarParcialPdv(nome) {
  const caminho = new URL(`../partes/${nome}.html`, import.meta.url);
  const resposta = await fetch(caminho, { cache: "no-cache" });
  if (!resposta.ok) throw new Error("Não foi possível carregar a estrutura do PDV.");
  const conteudo = await resposta.text();
  if (!conteudo.trim()) throw new Error("A estrutura do PDV está indisponível.");
  return conteudo;
}
