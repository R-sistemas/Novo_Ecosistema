function encaixarConteudo(destino) {
  const dialogo = destino.closest("dialog");
  const conteudo = document.getElementById(destino.dataset.pdvConteudo);
  const origem = conteudo.parentNode;
  const proximo = conteudo.nextSibling;
  new MutationObserver(() => {
    if (dialogo.open) {
      destino.append(conteudo);
    } else {
      origem.insertBefore(conteudo, proximo);
    }
  }).observe(dialogo, { attributes: true, attributeFilter: ["open"] });
}

export function configurarPaineisPdv() {
  const notice = document.getElementById("notice");
  const vendas = document.getElementById("area-vendas");
  const instalar = document.getElementById("instalar-pwa");
  const origem = instalar.parentNode;
  const proximo = instalar.nextSibling;
  const acoesManual = document.getElementById("pdv-manual-instalar");
  new MutationObserver(() => {
    if (vendas.hidden) origem.insertBefore(instalar, proximo);
    else acoesManual.append(instalar);
  }).observe(vendas, { attributes: true, attributeFilter: ["hidden"] });

  for (const botao of document.querySelectorAll("[data-pdv-abrir]")) {
    const painel = document.getElementById(botao.dataset.pdvAbrir);
    botao.addEventListener("click", () => {
      if (!painel.open) painel.showModal();
    });
  }
  for (const botao of document.querySelectorAll("[data-pdv-fechar]")) {
    botao.addEventListener("click", () => botao.closest("dialog").close());
  }
  for (const destino of document.querySelectorAll("dialog [data-pdv-conteudo]")) encaixarConteudo(destino);

  const retornos = document.querySelectorAll("[data-pdv-retorno]");
  new MutationObserver(() => {
    for (const retorno of retornos) {
      retorno.textContent = retorno.closest("dialog").open ? notice.textContent : "";
    }
  }).observe(notice, { childList: true, characterData: true, subtree: true });
  for (const retorno of retornos) {
    retorno.closest("dialog").addEventListener("close", () => { retorno.textContent = ""; });
  }
}
