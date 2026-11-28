import { estadosEntrega } from "../../estado-entrega.mjs";

const lista = document.getElementById("lista-pedidos-online-pdv");
const aviso = document.getElementById("aviso-pedidos-online-pdv");
const etapas = { novo: "Novo", preparo: "Em preparo", pronto: "Pronto", entregue: "Entregue" };
const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
let ultimaLista;

function atualizarAviso(texto) {
  if (aviso && aviso.textContent !== texto) aviso.textContent = texto;
}

export function mostrarPedidosOnline(pedidos) {
  if (!lista) return;
  const unicos = new Map(pedidos.filter(pedido => !pedido.adicional).map(pedido => [pedido.id, pedido]));
  const linhas = Array.from(unicos.values(), pedido => ({
    estado: pedido.estado,
    texto: [
      pedido.comanda ? `Comanda ${pedido.comanda}` : "",
      pedido.cliente,
      pedido.pagamento_entrega ? "Entrega" : pedido.mesa ? `Mesa ${pedido.mesa}` : "Retirada",
      estadosEntrega[pedido.estado_remo] ?? etapas[pedido.estado],
      Number.isFinite(pedido.total_centavos) ? moeda.format(pedido.total_centavos / 100) : "",
    ].filter(Boolean).join(" · "),
  }));
  const atual = JSON.stringify(linhas);
  if (atual !== ultimaLista) {
    ultimaLista = atual;
    lista.replaceChildren(...linhas.map(({ texto, estado }) => {
      const item = document.createElement("li");
      item.dataset.estado = estado;
      item.textContent = texto;
      return item;
    }));
    lista.hidden = !linhas.length;
  }
  const quantidade = linhas.length;
  atualizarAviso(quantidade === 0 ? "Nenhum pedido online em andamento."
    : quantidade === 1 ? "1 pedido em acompanhamento." : `${quantidade} pedidos em acompanhamento.`);
}

export function falhaPedidosOnline() {
  atualizarAviso("Conexão indisponível. Tentando atualizar os pedidos.");
}

export function limparPedidosOnline() {
  ultimaLista = undefined;
  if (lista) {
    lista.replaceChildren();
    lista.hidden = true;
  }
  atualizarAviso("Consultando pedidos…");
}

export function acompanharFilaVisivel(operacao, consultar) {
  const atualizar = () => {
    if (!document.hidden && !operacao.hidden) void consultar();
  };
  setInterval(atualizar, 5000);
  if (!lista) return;
  globalThis.addEventListener?.("online", atualizar);
  document.addEventListener?.("visibilitychange", atualizar);
}
