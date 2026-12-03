export function node(tag, texto, atributos = {}) {
  const elemento = document.createElement(tag);
  if (texto !== null && texto !== undefined) elemento.textContent = texto;
  for (const [chave, valor] of Object.entries(atributos)) {
    if (valor !== undefined && valor !== null) elemento.setAttribute(chave, valor);
  }
  return elemento;
}

export function botao(rotulo, acao, classe = "neutro") {
  const b = node("button", rotulo, { type: "button", class: classe });
  b.onclick = acao;
  return b;
}

export function bloco(titulo, ...filhos) {
  const seção = node("section", null, { class: "painel conteudo campos ed-bloco" });
  seção.append(node("h2", titulo), ...filhos);
  return seção;
}

export function grupo(titulo, ...filhos) {
  const detalhes = node("details", null, { class: "ed-grupo" });
  detalhes.append(node("summary", titulo), ...filhos);
  return detalhes;
}

function controle(campo) {
  const { nome, tipo = "text", valor, opcoes, ...atributos } = campo;
  const c = node(opcoes ? "select" : tipo === "textarea" ? "textarea" : "input", null, {
    name: nome, ...(!opcoes && tipo !== "textarea" && { type: tipo }), ...atributos
  });
  if (opcoes) c.append(...opcoes.map(([id, texto]) => new Option(texto, id)));
  if (tipo === "checkbox") c.checked = Boolean(valor);
  else if (valor !== undefined && valor !== null) c.value = valor;
  return c;
}

export function formulario(campos, rotulo, enviar) {
  const form = node("form", null, { class: "campos ed-form" });
  for (const [rotuloCampo, config] of campos) {
    const label = node("label", rotuloCampo);
    label.append(controle(config));
    form.append(label);
  }
  const status = node("p", "", { role: "status", class: "ed-estado" });
  const submit = node("button", rotulo, { type: "submit" });
  form.append(status, submit);
  let tentativa;
  form.onsubmit = async evento => {
    evento.preventDefault();
    if (submit.disabled) return;
    const dados = Object.fromEntries(new FormData(form));
    const chave = JSON.stringify(dados);
    if (!tentativa || tentativa.chave !== chave) tentativa = { chave, id: crypto.randomUUID() };
    status.textContent = "Salvando…";
    submit.disabled = true;
    try {
      await enviar(dados, tentativa.id);
      tentativa = undefined;
      if (form.isConnected) status.textContent = "Salvo.";
    } catch (erro) {
      status.textContent = erro.message;
    } finally {
      submit.disabled = false;
    }
  };
  return { form, status, submit };
}

export function tabela(colunas, linhas, vazio) {
  if (!linhas.length) return node("p", vazio, { class: "suave" });
  const tabela = node("table");
  const títulos = tabela.createTHead().insertRow();
  títulos.append(...colunas.map(nome => node("th", nome, { scope: "col" })));
  const corpo = tabela.createTBody();
  for (const linha of linhas) {
    const tr = corpo.insertRow();
    linha.forEach((valor, i) => {
      const td = tr.insertCell();
      td.append(node("span", colunas[i], { class: "rotulo", "aria-hidden": "true" }),
        valor instanceof Node ? valor : node("span", valor ?? "—"));
    });
  }
  const rolagem = node("div", null, { class: "ed-tabela", tabindex: "0", "aria-label": colunas.join(", ") });
  rolagem.append(tabela);
  return rolagem;
}

export function paginacao(pagina, mais, carregar) {
  const nav = node("nav", null, { class: "paginacao", "aria-label": "Navegar pelas páginas" });
  const anterior = botao("Anterior", () => carregar(pagina - 1));
  anterior.disabled = pagina <= 1;
  const proxima = botao("Próxima", () => carregar(pagina + 1));
  proxima.disabled = !mais;
  nav.append(anterior, node("span", "Página " + pagina), proxima);
  return nav;
}
