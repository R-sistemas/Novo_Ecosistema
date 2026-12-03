import { autenticar } from "./interface/acesso.mjs";
import { inventario } from "./interface/inventario.mjs";
import { auditoria } from "./interface/auditoria.mjs";
import { painelEd } from "./estacao-delivery/interface/painel.mjs";

const sair = () => acesso.sair("Sua sessão terminou ou o acesso foi revogado.");
const painel = inventario(sair);
const trilha = auditoria(sair);
const navInventario = document.getElementById("nav-inventario");
const navAuditoria = document.getElementById("nav-auditoria");
const ed = painelEd(() => {
  painel.fechar();
  trilha.fechar();
  navInventario.removeAttribute("aria-current");
  navAuditoria.removeAttribute("aria-current");
}, sair);

function mostrarInventario() {
  trilha.fechar();
  ed.fechar();
  navAuditoria.removeAttribute("aria-current");
  navInventario.setAttribute("aria-current", "page");
  painel.abrir();
}

navInventario.addEventListener("click", () => {
  if (!document.getElementById("auditoria").hidden || !document.getElementById("estacao-delivery-ca").hidden)
    mostrarInventario();
});
navAuditoria.onclick = () => {
  painel.fechar();
  ed.fechar();
  navInventario.removeAttribute("aria-current");
  navAuditoria.setAttribute("aria-current", "page");
  trilha.abrir();
};
const acesso = autenticar(() => {
  // Um link de prévia aberto em uma nova aba preserva o fragmento durante o login.
  trilha.fechar();
  navAuditoria.removeAttribute("aria-current");
  navInventario.setAttribute("aria-current", "page");
  painel.abrir();
  void ed.verificar();
}, () => { painel.fechar(); trilha.fechar(); ed.encerrar(); });
