import { enderecoRetirada, enviarRetirada } from "../dados/checkout.mjs";
import { criar, campo, botao } from "./componentes-cg.mjs";

export function mostrarEnderecoConfirmado(endereco) {
  const andamento = document.getElementById("andamento-pedido");
  let aviso = document.getElementById("endereco-retirada-confirmado");
  if (!aviso) {
    aviso = criar("p", null, { id: "endereco-retirada-confirmado", class: "painel-status" });
    andamento.append(aviso);
  }
  aviso.textContent = "Endereço de retirada · " + endereco;
}

export function prepararRecebimento({ estrutura, opcoes, seletor, slug, carrinho, aoRetirar, prepararOrigem }) {
  const botoes = [...seletor.querySelectorAll("[data-recebimento]")];
  const retirada = criar("form", null, { class: "panel ed-checkout-retirada" });
  const nome = campo("Seu nome", "cliente", { required: "", maxlength: 100 });
  const indicacao = criar("p", "", { role: "status" });
  const pagamento = criar("p", "Pagamento no estabelecimento.");
  const confirmar = botao("Confirmar retirada");
  const erro = criar("p", "", { role: "status" });
  retirada.append(nome, indicacao, pagamento, confirmar, erro);
  seletor.hidden = !opcoes.retirada;
  seletor.disabled = false;
  estrutura.form.before(seletor, retirada);
  const destino = criar("div", null, { hidden: "" });
  if (!opcoes.entrega && !opcoes.retirada) {
    destino.append(criar("p", "A loja está sem modalidade de recebimento disponível."));
    destino.hidden = false;
    estrutura.form.before(destino);
  }
  const lugarTotal = document.createComment("total do checkout");
  estrutura.totalAntigo.after(lugarTotal);
  const lugarItens = document.createComment("lista de itens do checkout");
  estrutura.itens.after(lugarItens);
  let versao = 0;
  let tentativa;

  async function escolher(modo) {
    const v = ++versao;
    const buscando = modo === "retirada";
    retirada.hidden = !buscando;
    estrutura.form.hidden = buscando || !opcoes.entrega;
    for (const b of botoes) {
      const ativo = b.dataset.recebimento === modo;
      b.hidden = !opcoes[b.dataset.recebimento];
      b.classList.toggle("selecionada", ativo);
      b.setAttribute("aria-pressed", String(ativo));
    }
    if (!buscando) {
      lugarItens.before(estrutura.itens);
      lugarTotal.before(estrutura.totalAntigo);
      if (opcoes.entrega && estrutura.form.closest("dialog").open) estrutura.render();
      return;
    }
    retirada.prepend(estrutura.itens, estrutura.totalAntigo);
    estrutura.itens.hidden = estrutura.totalAntigo.hidden = false;
    confirmar.disabled = true;
    erro.textContent = "";
    indicacao.textContent = "Consultando endereço de retirada…";
    try {
      const endereco = await enderecoRetirada(slug);
      if (v !== versao) return;
      if (!endereco) {
        indicacao.textContent = "Retirada indisponível. Confira as opções de recebimento.";
        return;
      }
      indicacao.textContent = "Endereço de retirada · " + endereco;
      confirmar.disabled = false;
    } catch {
      if (v === versao) indicacao.textContent = "Não foi possível consultar o endereço de retirada.";
    }
  }

  retirada.onsubmit = async evento => {
    evento.preventDefault();
    if (confirmar.disabled) return;
    const cliente = retirada.elements.cliente.value.trim();
    const itens = carrinho.itens();
    if (!cliente || !itens.length) { erro.textContent = "Informe seu nome e adicione itens ao pedido."; return; }
    const chave = JSON.stringify([cliente, itens]);
    if (!tentativa || tentativa.chave !== chave) tentativa = { chave, id: crypto.randomUUID() };
    confirmar.disabled = true;
    botoes.forEach(b => { b.disabled = true; });
    erro.textContent = "";
    try {
      await prepararOrigem?.(tentativa.id);
      const id = await enviarRetirada(slug, tentativa.id, cliente, itens);
      const endereco = await enderecoRetirada(slug, id).catch(() => null);
      await aoRetirar(id, endereco);
      retirada.reset();
      retirada.hidden = true;
      tentativa = undefined;
    } catch (falha) {
      erro.textContent = falha.status === 403 ? "A retirada deixou de estar disponível." : "Não foi possível confirmar a retirada. Tente novamente.";
    } finally {
      confirmar.disabled = false;
      botoes.forEach(b => { b.disabled = false; });
    }
  };

  for (const b of botoes) b.onclick = () => escolher(b.dataset.recebimento);
  void escolher(opcoes.entrega ? "entrega" : "");
}
