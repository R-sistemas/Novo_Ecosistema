import { contextoCg } from "../dados/cg.mjs";
import { criar, botao } from "./componentes-cg.mjs";
import { montarFichaCg } from "./ficha-cg.mjs";
import { montarAgendaCg } from "./agenda-cg.mjs";

export function prepararEdCg(area) {
  const raiz = criar("section", null, { id: "ed-cg", "aria-labelledby": "ed-cg-titulo" });
  let controle;
  async function abrir(empresa, aviso = "") {
    controle?.abort();
    controle = new AbortController();
    const { signal } = controle;
    raiz.remove();
    raiz.replaceChildren();
    if (!empresa) return;
    try {
      const contexto = await contextoCg(empresa, signal);
      if (signal.aborted || (!contexto.ficha && !contexto.agenda)) return;
      const titulo = criar("h2", "Estação Delivery", { id: "ed-cg-titulo" });
      const status = criar("p", aviso || "Carregando Estação Delivery…", { role: "status" });
      const atualizar = botao("Recarregar Estação Delivery", "button");
      atualizar.onclick = () => abrir(empresa);
      raiz.append(titulo, status, atualizar);
      area.prepend(raiz);
      if (!document.getElementById("ed-cg-css")) document.head.append(criar("link", null, {
        rel: "stylesheet", href: "/estacao-delivery/cg.css", id: "ed-cg-css"
      }));
      const anotar = mensagem => { if (!signal.aborted) void abrir(empresa, mensagem); };
      const paineis = await Promise.all([
        contexto.ficha ? montarFichaCg(empresa, contexto, anotar) : null,
        contexto.agenda ? montarAgendaCg(empresa, anotar) : null
      ]);
      if (signal.aborted) return;
      status.textContent = aviso;
      if (contexto.ficha) raiz.append(criar("p", contexto.retirada ? "Retirada habilitada pela Central." : "Retirada desabilitada pela Central."),
        criar("p", contexto.entrega ? "Entrega disponível no Cardápio Online." : "Entrega indisponível no Cardápio Online."));
      raiz.append(...paineis.filter(Boolean));
    } catch {
      if (!signal.aborted && raiz.isConnected) raiz.querySelector('[role="status"]').textContent = "Não foi possível carregar a Estação Delivery.";
    }
  }
  return abrir;
}
