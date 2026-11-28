import { carregarParcialPdv } from "../dados/pagina.mjs";
import { inserirDialogoCancelamentos } from "../../cancelar-comanda.mjs";
import { configurarPaineisPdv } from "./paineis-pdv.mjs";

async function prepararParcial(nome, id) {
  const parcial = document.createElement("template");
  parcial.innerHTML = await carregarParcialPdv(nome);
  if (!parcial.content.getElementById(id)) throw new Error("Estrutura do PDV inválida.");
  return parcial.content;
}

async function iniciarPagina() {
  const login = document.getElementById("login");
  try {
    const [administracao, vendas] = await Promise.all([
      prepararParcial("administracao", "area-administracao"),
      prepararParcial("vendas", "pdv-painel-caixa"),
    ]);
    document.querySelector('template[data-pdv-parcial="administracao"]').replaceWith(administracao);
    document.querySelector('template[data-pdv-parcial="vendas"]').replaceWith(vendas);
    inserirDialogoCancelamentos(document.getElementById("operacao"));
    configurarPaineisPdv();
    await import("../../pdv.mjs");
    login.inert = false;
  } catch {
    login.inert = true;
    const recarregar = document.createElement("button");
    recarregar.type = "button";
    recarregar.className = "secondary";
    recarregar.textContent = "Recarregar";
    recarregar.onclick = () => location.reload();
    document.getElementById("notice").replaceChildren(
      document.createTextNode("Não foi possível abrir o PDV. Verifique sua conexão e recarregue a página. "),
      recarregar,
    );
  }
}

void iniciarPagina();
