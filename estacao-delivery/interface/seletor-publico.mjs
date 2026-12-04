import { contarEvento } from "../dados/eventos-publicos.mjs";
import { sugerirCidade } from "../regras/localizacao-publica.mjs";

const chave = "ed:cidade:v1";
const links = [...document.querySelectorAll("a[data-cidade]")];
const cidades = links.map(link => ({
  alias: link.dataset.cidade, nome: link.querySelector("h2").textContent, link,
  latitude: Number(link.dataset.latitude), longitude: Number(link.dataset.longitude)
}));
const titulo = document.getElementById("titulo-cidades");
const localizar = document.getElementById("ed-localizar");
const painel = document.getElementById("ed-sugestao");
const status = document.getElementById("ed-localizacao-status");
const confirmar = document.getElementById("ed-confirmar");

function registrarSnapshot(cidade) {
  document.documentElement.dataset.edCidadeEscolhida = cidade.nome;
  navigator.serviceWorker?.controller?.postMessage({ tipo: "cidade", nome: cidade.nome });
}

function guardar(cidade) {
  let anterior;
  try {
    anterior = localStorage.getItem(chave);
    localStorage.setItem(chave, cidade.alias);
  } catch { /* A navegação por link continua disponível. */ }
  if (cidade.link.dataset.edProva && anterior !== cidade.alias)
    contarEvento(cidades.some(c => c.alias === anterior) ? "troca_cidade" : "escolha_cidade", { prova: cidade.link.dataset.edProva });
  registrarSnapshot(cidade);
}

function retomar() {
  if (location.hash === "#trocar") { titulo.focus(); return; }
  try {
    const alias = localStorage.getItem(chave);
    const anterior = cidades.find(cidade => cidade.alias === alias);
    if (anterior) { registrarSnapshot(anterior); location.replace(anterior.link.href); }
    else if (alias) localStorage.removeItem(chave);
  } catch { /* A seleção manual permanece disponível. */ }
}

function mostrar(cidade) {
  if (!cidade) {
    status.textContent = "Sua cidade não pôde ser sugerida. Escolha na lista.";
    return;
  }
  document.getElementById("ed-cidade-sugerida").textContent = "Parece que você está em " + cidade.nome + ".";
  confirmar.href = cidade.link.href;
  confirmar.onclick = () => guardar(cidade);
  painel.hidden = false;
  confirmar.focus();
}

for (const cidade of cidades) {
  cidade.link.addEventListener("click", () => guardar(cidade));
}
if (navigator.geolocation && cidades.some(cidade => Number.isFinite(cidade.latitude) && Number.isFinite(cidade.longitude))) {
  localizar.hidden = false;
  localizar.addEventListener("click", () => {
    localizar.disabled = true;
    painel.hidden = true;
    status.textContent = "Consultando sua localização…";
    function concluir(cidade) {
      localizar.disabled = false;
      status.textContent = "";
      mostrar(cidade);
    }
    navigator.geolocation.getCurrentPosition(
      resultado => concluir(sugerirCidade(cidades, resultado.coords)), () => concluir(null),
      { timeout: 8_000, maximumAge: 0, enableHighAccuracy: false }
    );
  });
}
document.getElementById("ed-ignorar").addEventListener("click", () => {
  painel.hidden = true;
  status.textContent = "";
  localizar.focus();
});
window.addEventListener("hashchange", () => { if (location.hash === "#trocar") titulo.focus(); });
retomar();
