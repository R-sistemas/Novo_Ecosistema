export function criar(tag, texto, atributos = {}) {
  const no = document.createElement(tag);
  if (texto != null) no.textContent = texto;
  for (const [nome, valor] of Object.entries(atributos)) if (valor != null) no.setAttribute(nome, valor);
  return no;
}

export function campo(rotulo, nome, config = {}) {
  const { tipo = "text", valor, opcoes, ...atributos } = config;
  const label = criar("label", rotulo);
  const input = criar(opcoes ? "select" : tipo === "textarea" ? "textarea" : "input", null, {
    name: nome, ...(!opcoes && tipo !== "textarea" && { type: tipo }), ...atributos
  });
  if (opcoes) input.append(...opcoes.map(([v, t]) => new Option(t, v)));
  if (tipo === "checkbox") input.checked = Boolean(valor);
  else if (valor != null) input.value = valor;
  label.append(input);
  return label;
}

export function botao(rotulo, tipo = "submit") { return criar("button", rotulo, { type: tipo }); }

export function acaoForm(form, status, salvar) {
  let pedido;
  form.onsubmit = async evento => {
    evento.preventDefault();
    const botoes = [...form.querySelectorAll('button[type="submit"]')];
    if (botoes.some(b => b.disabled)) return;
    const campos = new FormData(form);
    const acao = evento.submitter?.value || "";
    const valores = Object.fromEntries(campos);
    const identidade = JSON.stringify([acao, valores, form.dataset.midias]);
    if (!pedido || pedido.identidade !== identidade) pedido = { identidade, id: crypto.randomUUID() };
    botoes.forEach(b => { b.disabled = true; });
    status.textContent = "Salvando…";
    try {
      await salvar(valores, acao, pedido.id);
      pedido = undefined;
      if (form.isConnected) status.textContent = "Salvo.";
    } catch (erro) {
      status.textContent = erro.status === 409 ? "Os dados mudaram em outra sessão. Recarregue esta seção." : erro.message;
    } finally {
      botoes.forEach(b => { b.disabled = false; });
    }
  };
}

export function secao(titulo, aberta = false) {
  const d = criar("details", null, { class: "ed-cg-secao" });
  d.open = aberta;
  d.append(criar("summary", titulo));
  return d;
}
