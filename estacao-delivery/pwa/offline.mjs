fetch("/estacao-delivery/pwa/snapshot-local").then(r => r.ok ? r.json() : null).then(dados => {
  if (!dados) return;
  document.getElementById("ed-nome-cidade").textContent = dados.nome;
  document.getElementById("ed-ultima-consulta").textContent = "Última consulta: " +
    new Intl.DateTimeFormat("pt-BR", {dateStyle:"short",timeStyle:"short"}).format(dados.consultado);
  document.getElementById("ed-ultima-cidade").hidden = false;
}).catch(() => {});

addEventListener("online", () => location.reload());
