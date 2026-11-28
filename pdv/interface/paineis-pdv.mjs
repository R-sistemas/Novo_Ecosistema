function encaixarConteudo(dialogo) {
  const conteudo = document.getElementById(dialogo.dataset.pdvConteudo);
  const origem = conteudo.parentNode;
  const proximo = conteudo.nextSibling;
  const destino = dialogo.querySelector("[data-pdv-encaixe]");
  new MutationObserver(() => {
    if (dialogo.open) {
      destino.append(conteudo);
      if (dialogo.id === "pdv-painel-operacoes") conteudo.querySelector("button").focus();
    } else {
      origem.insertBefore(conteudo, proximo);
    }
  }).observe(dialogo, { attributes: true, attributeFilter: ["open"] });
}

export function configurarPaineisPdv() {
  const notice = document.getElementById("notice");
  for (const botao of document.querySelectorAll("[data-pdv-abrir]")) {
    const painel = document.getElementById(botao.dataset.pdvAbrir);
    botao.addEventListener("click", () => {
      if (!painel.open) painel.showModal();
    });
  }
  for (const botao of document.querySelectorAll("[data-pdv-fechar]")) {
    botao.addEventListener("click", () => botao.closest("dialog").close());
  }
  for (const painel of document.querySelectorAll("dialog[data-pdv-conteudo]")) encaixarConteudo(painel);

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
