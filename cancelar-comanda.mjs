import { listarCancelamentos, resolverCancelamento, solicitarCancelamento } from "./pdv/dados/comandas.mjs";

const etapas = { novo: "Novo", preparo: "Em preparo", pronto: "Pronto", entregue: "Entregue" };

export function inserirDialogoCancelamentos(raiz) {
  const modelo = document.createElement("template");
  modelo.innerHTML = `<dialog id="dialogo-cancelamentos" class="frente-comandas" aria-labelledby="titulo-cancelamentos">
<h2 id="titulo-cancelamentos">Cancelamentos de comanda</h2>
<p>Comandas de mesa sem cobrança ou recebimento. Depois de iniciado o preparo, o gestor decide sobre o cancelamento.</p>
<form id="buscar-cancelamentos">
  <label for="numero-cancelamentos">Número da comanda ou da mesa</label><input id="numero-cancelamentos" type="search" inputmode="numeric">
  <button type="submit" class="secondary">Buscar ou atualizar</button>
</form>
<div id="lista-cancelamentos"></div>
<form id="form-cancelamento" hidden>
  <p id="comanda-cancelamento"></p>
  <div id="decisao-cancelamento" hidden><label for="resultado-cancelamento">Decisão do gestor</label>
  <select id="resultado-cancelamento"><option value="aprovar">Aprovar cancelamento</option><option value="negar">Negar e retomar pedido</option></select></div>
  <label id="rotulo-motivo-cancelamento" for="motivo-cancelamento">Motivo</label>
  <textarea id="motivo-cancelamento" minlength="3" maxlength="240" rows="2" required></textarea>
  <button id="confirmar-cancelamento">Confirmar</button>
</form>
<p id="aviso-cancelamento" role="status"></p>
<details id="historico-cancelamentos" hidden><summary>Últimas decisões</summary><ul id="lista-historico-cancelamentos"></ul></details>
<button id="fechar-cancelamentos" type="button" class="secondary">Voltar</button>
</dialog>`;
  const dialogo = modelo.content.firstElementChild;
  raiz.append(dialogo);
  return dialogo;
}

export function configurarCancelamentos({ dialogo, empresa, atualizar }) {
  const el = id => dialogo.querySelector("#" + id);
  const busca = el("buscar-cancelamentos");
  const formulario = el("form-cancelamento");
  const motivo = el("motivo-cancelamento");
  const rotulo = el("rotulo-motivo-cancelamento");
  const decisao = el("resultado-cancelamento");
  const aviso = el("aviso-cancelamento");
  let selecionada, tentativa, geracao = 0;

  function vigia() {
    const atual = geracao;
    const loja = empresa();
    return () => atual === geracao && empresa() === loja;
  }

  function limpar() {
    geracao++;
    selecionada = tentativa = undefined;
    dialogo.inert = false;
    if (dialogo.open) dialogo.close();
    busca.reset();
    formulario.reset();
    formulario.hidden = true;
    el("comanda-cancelamento").textContent = aviso.textContent = "";
    el("lista-cancelamentos").replaceChildren();
    el("lista-historico-cancelamentos").replaceChildren();
    const historico = el("historico-cancelamentos");
    historico.hidden = true;
    historico.open = false;
  }

  function escolher(comanda, gestor) {
    selecionada = comanda;
    formulario.reset();
    formulario.hidden = false;
    el("comanda-cancelamento").textContent = `Mesa ${comanda.mesa} · Comanda ${comanda.comanda} · ${comanda.cliente}` +
      (comanda.solicitacao ? ` · Motivo informado: ${comanda.motivo}` : "");
    el("decisao-cancelamento").hidden = !comanda.solicitacao;
    el("confirmar-cancelamento").textContent = comanda.solicitacao ? "Registrar decisão" :
      comanda.iniciou_preparo && !gestor ? "Solicitar autorização" : "Confirmar cancelamento";
    aviso.textContent = "";
    atualizarMotivo();
    (comanda.solicitacao ? decisao : motivo).focus();
  }

  function atualizarMotivo() {
    const ocultar = Boolean(selecionada?.solicitacao && decisao.value === "aprovar");
    motivo.hidden = rotulo.hidden = motivo.disabled = ocultar;
    rotulo.textContent = selecionada?.solicitacao ? "Motivo da negativa" : "Motivo do cancelamento";
  }

  async function carregar() {
    const vigente = vigia();
    formulario.hidden = true;
    const { comandas, gestor, historico } = await listarCancelamentos({
      p_empresa: empresa(), p_busca: el("numero-cancelamentos").value
    });
    if (!vigente()) return;
    const lista = el("lista-cancelamentos");
    lista.replaceChildren(...comandas.map(comanda => {
      const linha = document.createElement("div");
      linha.className = "row";
      const resumo = document.createElement("p");
      resumo.textContent = `Mesa ${comanda.mesa} · Comanda ${comanda.comanda} · ${comanda.cliente} · ${etapas[comanda.estado]}` +
        (comanda.solicitacao ? " · Aguardando autorização" : "");
      linha.append(resumo);
      if (!comanda.solicitacao || gestor) {
        const botao = document.createElement("button");
        botao.type = "button";
        botao.className = "secondary";
        botao.textContent = comanda.solicitacao ? "Revisar solicitação" : "Selecionar para cancelar";
        botao.onclick = () => escolher(comanda, gestor);
        linha.append(botao);
      }
      return linha;
    }));
    if (!comandas.length) lista.textContent = "Nenhuma comanda disponível para cancelamento nesta busca.";
    el("historico-cancelamentos").hidden = !historico.length;
    el("lista-historico-cancelamentos").replaceChildren(...historico.map(item => {
      const linha = document.createElement("li");
      const horario = new Date(item.horario).toLocaleString("pt-BR");
      linha.textContent = `Comanda ${item.comanda} · ${item.estado === "cancelado" ? "Cancelada" : "Cancelamento negado"} · ${horario}. ` +
        `Solicitado por ${item.solicitado_por}. Decidido por ${item.resolvido_por}. Motivo: ${item.motivo}` +
        (item.decisao ? `. Negativa: ${item.decisao}` : "");
      return linha;
    }));
  }

  async function executarNoDialogo(acao) {
    if (dialogo.inert) return;
    const vigente = vigia();
    dialogo.inert = true;
    aviso.textContent = "";
    try { await acao(); }
    catch (erro) { if (vigente()) aviso.textContent = erro.message; }
    finally { if (vigente()) dialogo.inert = false; }
  }

  function abrir(numero) {
    if (dialogo.open || !empresa()) return;
    limpar();
    el("numero-cancelamentos").value = numero ?? "";
    dialogo.showModal();
    void executarNoDialogo(carregar);
  }

  el("fechar-cancelamentos").onclick = limpar;
  dialogo.oncancel = evento => {
    evento.preventDefault();
    if (!dialogo.inert) limpar();
  };
  decisao.onchange = atualizarMotivo;
  busca.onsubmit = evento => { evento.preventDefault(); void executarNoDialogo(carregar); };
  formulario.onsubmit = evento => {
    evento.preventDefault();
    void executarNoDialogo(async () => {
      const vigente = vigia();
      const comanda = selecionada;
      if (!comanda) return;
      let resultado;
      if (comanda.solicitacao) {
        const aprovar = decisao.value === "aprovar";
        await resolverCancelamento({ p_empresa: empresa(), p_id: comanda.solicitacao,
          p_aprovar: aprovar, p_decisao: aprovar ? null : motivo.value.trim() });
        resultado = aprovar ? "cancelado" : "negado";
      } else {
        const dados = { p_empresa: empresa(), p_pedido: comanda.id, p_motivo: motivo.value.trim() };
        const chave = JSON.stringify(dados);
        if (tentativa?.chave !== chave) tentativa = { chave, id: crypto.randomUUID() };
        resultado = await solicitarCancelamento({ ...dados, p_id: tentativa.id });
        if (vigente()) tentativa = undefined;
      }
      if (!vigente()) return;
      atualizar(comanda.id, resultado);
      const mensagens = { cancelado: "Comanda cancelada. A cozinha foi avisada.",
        pendente: "Solicitação enviada ao gestor. O preparo está pausado.", negado: "Cancelamento negado. A comanda voltou ao fluxo." };
      await carregar();
      if (vigente()) aviso.textContent = mensagens[resultado];
    });
  };
  return { abrir, limpar };
}
