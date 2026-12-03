import { operar } from "../dados/ca.mjs";
import { dias, hora, turno, dataUtc } from "../regras/horarios.mjs";
import { bloco, formulario, grupo, node } from "./componentes.mjs";

function intervalos(prefixo, valores = []) {
  return [1, 2].flatMap(ordem => [
    ["Início " + ordem, { nome: prefixo + "inicio" + ordem, tipo: "time", valor: hora(valores[ordem - 1]?.inicio) }],
    ["Fim " + ordem, { nome: prefixo + "fim" + ordem, tipo: "time", valor: hora(valores[ordem - 1]?.fim) }]
  ]);
}

function calcularTurnos(dados, prefixo) {
  return [1, 2].flatMap(ordem => {
    const janela = turno(dados[prefixo + "inicio" + ordem], dados[prefixo + "fim" + ordem]);
    return janela ? [{ ...janela, ordem }] : [];
  });
}

function semanal(loja, salvo) {
  const a = loja.agenda;
  const { form } = formulario([
    ["Fuso IANA", { nome: "fuso", valor: a.fuso ?? "America/Sao_Paulo", required: "", maxlength: 80 }],
    ["Mensagem de fechamento", { nome: "mensagem", valor: a.mensagem, maxlength: 240 }]
  ], "Salvar agenda", async (dados, requisicao) => {
    const turnos = dias.flatMap((_, i) => calcularTurnos(dados, i + "-").map(t => ({ ...t, dia_iso: i + 1 })));
    await operar("agenda", { empresa: loja.id, revisao: a.revisao, fuso: dados.fuso,
      mensagem: dados.mensagem.trim() || null, turnos, requisicao });
    salvo("Agenda salva.");
  });
  const grade = node("div", null, { class: "ed-turnos" });
  for (const [indice, dia] of dias.entries()) {
    const field = node("fieldset", null, { class: "ed-dia" });
    field.append(node("legend", dia));
    const valores = [1, 2].map(ordem => a.turnos.find(t => t.dia_iso === indice + 1 && t.ordem === ordem));
    for (const [texto, dados] of intervalos(indice + "-", valores)) {
      const label = node("label", texto);
      label.append(node("input", null, { name: dados.nome, type: "time", value: dados.valor }));
      field.append(label);
    }
    grade.append(field);
  }
  form.lastElementChild.before(node("p", "Fim igual ou anterior ao início indica término no dia seguinte.", { class: "suave" }), grade);
  return grupo("Agenda semanal", form);
}

function intervencao(loja, salvo) {
  const a = loja.agenda;
  const c = a.comando;
  const vigente = c && Date.parse(c.inicio) <= Date.now() && Date.now() < Date.parse(c.fim);
  const resumo = c ? "Último comando: " + c.modo + (vigente ? " · vigente" : " · fora da vigência") : "Modo automático";
  const { form } = formulario([
    ["Modo CA", { nome: "modo", opcoes: [["AUTO", "Automático"], ["ABERTO", "Aberto"], ["FECHADO", "Fechado"]], valor: c?.modo ?? "AUTO" }],
    ["Início UTC", { nome: "inicio", tipo: "datetime-local", valor: dataUtc(c?.inicio) }],
    ["Fim UTC", { nome: "fim", tipo: "datetime-local", valor: dataUtc(c?.fim) }],
    ["Motivo", { nome: "motivo", required: "", maxlength: 240 }]
  ], "Salvar comando", async (dados, requisicao) => {
    if (dados.modo !== "AUTO" && (!dados.inicio || !dados.fim)) throw new Error("Informe início e fim da vigência UTC.");
    await operar("comando", {
      empresa: loja.id, revisao: a.revisao, modo: dados.modo,
      inicio: dados.modo === "AUTO" ? null : dados.inicio + ":00Z",
      fim: dados.modo === "AUTO" ? null : dados.fim + ":00Z", motivo: dados.motivo, requisicao
    });
    salvo("Comando CA salvo.");
  });
  return grupo("Intervenção CA", node("p", resumo, { class: "suave" }), form);
}

function excecoes(loja, salvo) {
  const a = loja.agenda;
  const { form } = formulario([
    ["Data local da loja", { nome: "dia", tipo: "date", required: "" }],
    ["Exceção", { nome: "tipo", opcoes: [["fechada", "Dia fechado"], ["turnos_especiais", "Horário especial"], ["remover", "Remover exceção"]] }],
    ...intervalos("especial-"),
    ["Motivo", { nome: "motivo", required: "", maxlength: 240 }]
  ], "Salvar exceção", async (dados, requisicao) => {
    const turnos = dados.tipo === "turnos_especiais" ? calcularTurnos(dados, "especial-") : [];
    await operar("excecao", { empresa: loja.id, revisao: a.revisao, dia: dados.dia, tipo: dados.tipo,
      turnos, motivo: dados.motivo, requisicao });
    salvo("Exceção atualizada.");
  });
  const lista = node("ul");
  for (const x of a.excecoes) {
    const horarios = x.turnos.map(t => hora(t.inicio) + "–" + hora(t.fim)).join(" e ");
    const editar = node("button", "Editar " + x.dia, { type: "button", class: "neutro" });
    editar.onclick = () => {
      form.elements.dia.value = x.dia;
      form.elements.tipo.value = x.tipo;
      form.elements.motivo.value = x.motivo;
      for (const ordem of [1, 2]) {
        form.elements["especial-inicio" + ordem].value = hora(x.turnos[ordem - 1]?.inicio);
        form.elements["especial-fim" + ordem].value = hora(x.turnos[ordem - 1]?.fim);
      }
      form.elements.dia.focus();
    };
    const item = node("li");
    item.append(node("span", x.dia + " · " + (horarios || "Fechada") + " · " + x.motivo), editar);
    lista.append(item);
  }
  return grupo("Exceções de data", lista, form);
}

export function agenda(loja, salvo) {
  return bloco("Agenda", semanal(loja, salvo), ...(!loja.agenda.revisao
    ? [node("p", "Salve a agenda-base para configurar intervenções e exceções.", { class: "suave" })]
    : [intervencao(loja, salvo), excecoes(loja, salvo)]));
}
