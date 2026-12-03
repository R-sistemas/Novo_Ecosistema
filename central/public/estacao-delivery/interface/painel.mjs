import { operar } from "../dados/ca.mjs";
import { botao, node } from "./componentes.mjs";
import { cidades } from "./cidades.mjs";
import { lojas } from "./lojas.mjs";
import { fichas, previa } from "./moderacao.mjs";
import { trilha, metricas } from "./leituras.mjs";

const caminhoPrevia = "/estacao-delivery/previa";
const areas = [
  ["Cidades", cidades, ["ed.cidade.gerir", "ed.vinculo.gerir", "ed.ficha.revisar"]],
  ["Lojas", lojas, ["ed.vinculo.gerir", "ed.retirada.gerir", "ed.publicacao.gerir", "ed.agenda.intervir"]],
  ["Fichas", fichas, ["ed.ficha.revisar"]],
  ["Auditoria ED", trilha, ["ed.auditoria.ler"]],
  ["Métricas", metricas, ["ed.metricas.ler"]]
];

function tokenDaRota() {
  if (location.pathname !== caminhoPrevia) return null;
  return new URLSearchParams(location.hash.slice(1)).get("token");
}

export function painelEd(aoAbrir, sair) {
  const raiz = node("section", null, { id: "estacao-delivery-ca", "aria-label": "Estação Delivery", hidden: "" });
  const nav = node("button", "Estação Delivery", { id: "nav-estacao-delivery", type: "button", hidden: "" });
  document.getElementById("nav-auditoria").after(nav);
  document.querySelector("main").append(raiz);
  let capacidades = new Set();
  let sessao = 0;
  let tela = 0;

  function limparRota() {
    if (location.pathname === caminhoPrevia) history.replaceState(null, "", "/");
  }

  function fechar() {
    tela++;
    raiz.hidden = true;
    raiz.replaceChildren();
    nav.removeAttribute("aria-current");
    limparRota();
  }

  function renderizar(carregar, aviso = "") {
    const vez = ++tela;
    const visiveis = areas.filter(([, , codigos]) => codigos.some(c => capacidades.has(c)));
    const cabecalho = node("div", null, { class: "hero" });
    const titulo = node("h1", "Estação Delivery", { tabindex: "-1" });
    cabecalho.append(titulo);
    const ferramentas = node("nav", null, { class: "ed-nav", "aria-label": "Operações da Estação Delivery" });
    for (const [rotulo, area] of visiveis) ferramentas.append(botao(rotulo, () => {
      limparRota();
      renderizar(area);
    }));
    const status = node("p", aviso || "Carregando…", { role: "status" });
    raiz.replaceChildren(cabecalho, ferramentas, status);
    titulo.focus();
    const ctx = {
      tem: codigo => capacidades.has(codigo),
      voltar: (area, mensagem) => { if (vez === tela) renderizar(area, mensagem); },
      aviso: mensagem => { if (vez === tela) status.textContent = mensagem; },
      irPrevia: token => {
        if (vez !== tela) return;
        history.pushState(null, "", caminhoPrevia + "#token=" + encodeURIComponent(token));
        renderizar(c => previa(c, token));
      },
      sairPrevia: mensagem => {
        if (vez !== tela) return;
        limparRota();
        renderizar(fichas, mensagem);
      }
    };
    Promise.resolve().then(() => carregar(ctx)).then(conteudo => {
      if (vez !== tela) return;
      status.textContent = aviso;
      raiz.append(conteudo);
    }).catch(erro => {
      if (vez !== tela) return;
      if (erro.status === 401) sair();
      else status.textContent = erro.message;
    });
  }

  function abrir(token = null) {
    if (nav.hidden) return;
    if (!document.getElementById("estacao-delivery-css")) document.head.append(node("link", null, {
      id: "estacao-delivery-css", rel: "stylesheet", href: "/estacao-delivery.css"
    }));
    aoAbrir();
    raiz.hidden = false;
    nav.setAttribute("aria-current", "page");
    const primeira = areas.find(([, , codigos]) => codigos.some(c => capacidades.has(c)));
    if (token && capacidades.has("ed.ficha.revisar")) renderizar(c => previa(c, token));
    else if (primeira) {
      const linkIndisponivel = location.pathname === caminhoPrevia;
      limparRota();
      renderizar(primeira[1], linkIndisponivel ? "Prévia indisponível." : "");
    }
  }

  nav.onclick = () => abrir();
  window.addEventListener("popstate", () => {
    if (nav.hidden) return;
    if (location.pathname === caminhoPrevia) abrir(tokenDaRota());
    else if (!raiz.hidden && capacidades.has("ed.ficha.revisar")) renderizar(fichas);
  });
  return {
    fechar,
    async verificar() {
      const vez = ++sessao;
      try {
        const contexto = await operar("contexto");
        if (vez !== sessao) return;
        capacidades = new Set(contexto.capacidades);
        nav.hidden = !contexto.ativa;
        if (contexto.ativa && location.pathname === caminhoPrevia) abrir(tokenDaRota());
        else if (location.pathname === caminhoPrevia) limparRota();
      } catch {
        // A área existente continua disponível se a extensão estiver ausente.
        if (vez === sessao) { nav.hidden = true; limparRota(); }
      }
    },
    encerrar() {
      sessao++;
      capacidades = new Set();
      nav.hidden = true;
      fechar();
    }
  };
}
