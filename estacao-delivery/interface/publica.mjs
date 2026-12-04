import { arteEd, descricaoCidade, tagsSociais } from "../regras/cabecalho-publico.mjs";

export const html = valor => String(valor ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);

function link(valor) {
  if (typeof valor !== "string" || /[\\\u0000-\u0020]/.test(valor)) return "/";
  return /^\/(?!\/)/.test(valor) || /^https?:\/\/[^/?#]+(?:[/?#]|$)/.test(valor) ? valor : "/";
}

function trocar(raiz) { return html(link(raiz) + "#trocar"); }
function controleTroca(raiz) {
  return `<a class="secundario ed-troca" href="${trocar(raiz)}">Trocar cidade</a>`;
}

function abertura(cidade, raiz) {
  const marca = cidade ? `<h1 class="loja">${html(cidade.nome)}</h1><small>Estação Delivery</small>`
    : '<strong class="loja">Estação Delivery</strong>';
  return `<header><div class="limite cabecalho"><span class="marca" aria-hidden="true">ED</span>
    <div class="ed-titulo">${marca}</div>${controleTroca(raiz)}</div></header>`;
}

function rodape(raiz, inicio) {
  return `<footer class="rodape"><small>Estação Delivery</small></footer></main>
    <nav id="barra-cardapio" aria-label="Navegação da Estação Delivery"><div class="limite barra ed-barra">
    <a class="secundario" href="${html(link(inicio))}">Início</a>
    <a class="secundario" href="${trocar(raiz)}">Cidades</a></div></nav>`;
}

function seletor(cidades, raiz) {
  const lista = cidades.map(c => {
    const coords = Number.isFinite(c.latitude) && Number.isFinite(c.longitude)
      ? ` data-latitude="${c.latitude}" data-longitude="${c.longitude}"` : "";
    return `<a class="item ed-cidade" href="${html(link(c.url))}" data-cidade="${html(c.alias)}"${c.prova ? ` data-ed-prova="${html(c.prova)}"` : ""}${coords}>
      <span class="sem-foto" aria-hidden="true">◇</span>
      <div><h2>${html(c.nome)}</h2>${c.uf ? `<p>${html(c.uf)}</p>` : ""}</div>
      <span class="ed-seta" aria-hidden="true">›</span></a>`;
  }).join("");
  return `<section id="trocar" aria-labelledby="titulo-cidades">
    <h1 id="titulo-cidades" tabindex="-1">Escolha sua cidade</h1>
    ${lista ? `<div class="itens ed-cidades">${lista}</div>` : "<p>Nenhuma cidade disponível no momento.</p>"}
    </section>
    <div class="ed-acoes"><button id="ed-localizar" class="secundario" type="button" hidden>Usar minha localização</button></div>
    <p id="ed-localizacao-status" role="status"></p>
    <aside id="ed-sugestao" class="status painel-status" aria-labelledby="ed-cidade-sugerida" hidden>
      <p id="ed-cidade-sugerida"></p><div class="ed-acoes">
        <a id="ed-confirmar" class="primario" href="${html(link(raiz))}">Confirmar cidade</a>
        <button id="ed-ignorar" class="secundario" type="button">Ignorar</button>
      </div>
    </aside>`;
}

function cartao(loja) {
  const dimensao = loja.evento ? ` data-ed-caminho="${html(loja.caminho)}"` : "";
  const nome = html(loja.nome);
  const destino = html(link(loja.url));
  const foto = [loja.foto, loja.logo].find(url => typeof url === "string" && /^\/(?![\/\\])[^\s\\]*$/.test(url));
  const aberta = loja.status === "aberta";
  return `<article class="item">
    <a class="produto-detalhe" href="${destino}"${dimensao} aria-label="Abrir o cardápio de ${nome}">
      ${foto ? `<img src="${html(foto)}" alt="" loading="lazy" decoding="async">`
    : '<span class="sem-foto" aria-hidden="true">◇</span>'}
      <div class="legenda"><h3>${nome}</h3><p>${html(loja.segmento)}</p>
      ${loja.bairro ? `<p>${html(loja.bairro)}</p>` : ""}</div>
    </a><div class="rodape-produto ed-rodape-card">
      <span class="selo ed-selo${aberta ? "" : " ed-fechada"}">${aberta ? "Aberta" : "Fechada"}</span>
      <a class="secundario" href="${destino}"${dimensao} aria-label="Ver cardápio de ${nome}">Ver cardápio</a>
    </div></article>`;
}

function diretorio(cidade, lojas, consulta, proxima, raiz) {
  const acao = html(link(cidade.url));
  const vazio = `<section class="status painel-status" aria-labelledby="busca-vazia">
    <h2 id="busca-vazia">Nenhum estabelecimento encontrado</h2>
    <div class="ed-acoes"><a class="primario" href="${acao}">Limpar busca</a>
      ${controleTroca(raiz)}</div></section>`;
  return `<section class="ed-intro"><h2>O comércio de ${html(cidade.nome)} em um só lugar</h2>
    <p class="muted">Shopping virtual com entrega</p></section>
    <section id="vitrine" aria-labelledby="titulo-diretorio">
      <form method="get" action="${acao}" class="ed-busca" role="search">
        <label class="busca"><span class="ed-so-leitor">Buscar estabelecimento</span>
          <input id="busca-cardapio" type="search" name="q" maxlength="100"
            value="${html(consulta)}" placeholder="Buscar estabelecimento por nome"></label>
        <button class="secundario" type="submit">Buscar</button>
      </form>
      <h2 id="titulo-diretorio" class="catalogo-titulo">Estabelecimentos</h2>
      ${lojas.length ? `<div class="faixa ed-grid">${lojas.map(cartao).join("")}</div>` : vazio}
      ${proxima ? `<div class="ed-acoes"><a class="secundario" href="${html(link(proxima))}">Próxima página</a></div>` : ""}
    </section>`;
}

function mensagem(modo, raiz) {
  const ausente = modo === "404";
  const loja = modo === "loja-indisponivel";
  return `<section class="status painel-status"><h1>${ausente ? "Página não encontrada" : loja ? "Estabelecimento indisponível" : "Estação Delivery indisponível"}</h1>
    <p>${ausente || loja ? "Esta página não está disponível." : "Tente acessar novamente em instantes."}</p>
    <div class="ed-acoes">${controleTroca(raiz)}</div></section>`;
}

export function renderizarEstacao({ modo, cidades = [], cidade, lojas = [], consulta = "",
  proxima, raiz = "/", canonical, noindex = false, seo = false, evento = false, pwa = "" }) {
  const lista = modo === "diretorio";
  const inicio = modo === "seletor";
  const titulo = lista ? cidade.nome + " | Estação Delivery" : "Estação Delivery";
  const descricao = lista ? descricaoCidade(cidade.nome) : "Escolha sua cidade na Estação Delivery.";
  const imagem = canonical && new URL(lista ? "/_ed/capa.png" : arteEd, canonical).href;
  const conteudo = lista ? diretorio(cidade, lojas, consulta, proxima, raiz)
    : inicio ? seletor(cidades, raiz) : mensagem(modo, raiz);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="description" content="${html(descricao)}">
    <meta name="theme-color" content="#175d2d">
    <title>${html(titulo)}</title>
    ${seo && canonical ? tagsSociais({titulo,descricao,canonical,imagem}, html) : ""}
    ${(noindex || consulta || (!lista && !inicio)) ? '<meta name="robots" content="noindex,follow">' : ""}
    ${canonical ? `<link rel="canonical" href="${html(link(canonical))}">` : ""}
    <link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/cardapio.css">
    <link rel="stylesheet" href="/estacao-delivery/publica.css">
    ${inicio && cidades.length ? '<script type="module" src="/estacao-delivery/interface/seletor-publico.mjs"></script>' : ""}
    ${evento && lista ? '<script type="module" src="/estacao-delivery/interface/eventos-publicos.mjs"></script>' : ""}
    ${pwa}
    </head><body>${abertura(lista ? cidade : null, raiz)}<main class="limite">${conteudo}
    ${rodape(raiz, lista ? cidade.url : raiz)}</body></html>`;
}
