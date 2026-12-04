import { contarEvento } from "../dados/eventos-publicos.mjs";

contarEvento("pagina_cidade");
document.addEventListener("click", e => {
  const link = e.target.closest("a[data-ed-caminho]");
  if (link && !e.defaultPrevented) contarEvento("clique_co", { caminho: link.dataset.edCaminho });
});
