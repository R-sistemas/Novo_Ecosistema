import { lerAgenda, salvarAgenda, comandoAgenda, excecaoAgenda } from "../dados/cg.mjs";
import { dias, formatarHora, turnosDosCampos, dataUtc } from "../regras/agenda-cg.mjs";
import { criar, campo, botao, secao, acaoForm } from "./componentes-cg.mjs";

const modos = [["AUTO","Automático"],["ABERTO","Aberto"],["FECHADO","Fechado"]];
const disponibilidade = { aberta: "Aberta", pausa: "Fechada por comando", fora_do_horario: "Fechada por horário", indisponivel: "Agenda pendente" };

function faixa(prefixo, valores) {
  return [1, 2].flatMap(i => [
    campo("Início " + i, prefixo + "inicio" + i, { tipo: "time", valor: formatarHora(valores[i - 1]?.inicio) }),
    campo("Fim " + i, prefixo + "fim" + i, { tipo: "time", valor: formatarHora(valores[i - 1]?.fim) })
  ]);
}

function formulario(campos, titulo, salvar) {
  const form = criar("form", null, { class: "ed-cg-form" });
  const estado = criar("p", null, { role: "status" });
  form.append(...campos, estado, botao(titulo));
  acaoForm(form, estado, salvar);
  return form;
}

function semanal(empresa, a, recarregar) {
  const grade = criar("div", null, { class: "ed-cg-semana" });
  dias.forEach((dia, i) => {
    const grupo = criar("fieldset");
    grupo.append(criar("legend", dia),
      ...faixa(i + "-", [1, 2].map(ordem => a.turnos.find(t => t.dia_iso === i + 1 && t.ordem === ordem))));
    grade.append(grupo);
  });
  return formulario([
    campo("Fuso horário IANA", "fuso", { valor: a.fuso ?? "America/Sao_Paulo", required: "", maxlength: 80 }),
    campo("Mensagem de fechamento", "mensagem", { valor: a.mensagem, maxlength: 240 }),
    criar("p", "Dia sem turnos fica fechado. Se o fim for igual ou anterior ao início, o turno termina no dia seguinte."),
    grade
  ], "Salvar agenda", async (d, _, req) => {
    const turnos = dias.flatMap((_, i) => turnosDosCampos(d, i + "-").map(t => ({ dia_iso: i + 1, ...t })));
    await salvarAgenda(empresa, a.revisao, d.fuso, d.mensagem.trim() || null, turnos, req);
    recarregar("Agenda atualizada.");
  });
}

function intervencao(empresa, a, recarregar) {
  const cg = a.comandos.CG;
  const detalhes = secao("Abertura e fechamento manual");
  detalhes.append(criar("p", "Modo atual do lojista · " + (cg?.vigente ? cg.modo : "AUTO")));
  if (a.comandos.CA?.vigente && a.comandos.CA.modo !== "AUTO") {
    detalhes.append(criar("p", "Intervenção da Central vigente até " + new Date(a.comandos.CA.fim).toLocaleString("pt-BR") + "."));
  }
  detalhes.append(formulario([
    campo("Modo", "modo", { opcoes: modos, valor: cg?.vigente ? cg.modo : "AUTO" }),
    campo("Início UTC (vazio para aplicar agora)", "inicio", { tipo: "datetime-local" }),
    campo("Fim UTC", "fim", { tipo: "datetime-local", valor: dataUtc(cg?.vigente ? cg.fim : null) }),
    campo("Motivo da alteração", "motivo", { required: "", maxlength: 240 })
  ], "Aplicar modo", async (d, _, req) => {
    const manual = d.modo !== "AUTO";
    if (manual && !d.fim) throw new Error("Informe o fim da vigência.");
    await comandoAgenda(empresa, a.revisao, { modo: d.modo,
      inicio: manual && d.inicio ? d.inicio + ":00Z" : null, fim: manual ? d.fim + ":00Z" : null,
      motivo: d.motivo }, req);
    recarregar("Modo da loja atualizado.");
  }));
  return detalhes;
}

function excecoes(empresa, a, recarregar) {
  const detalhes = secao("Feriados e exceções");
  const form = formulario([
    campo("Data local da loja", "dia", { tipo: "date", required: "" }),
    campo("Regra para a data", "tipo", { opcoes: [["fechada","Dia fechado"],["turnos_especiais","Turnos especiais"],["remover","Remover exceção"]] }),
    ...faixa("esp-", []), campo("Motivo da exceção", "motivo", { required: "", maxlength: 240 })
  ], "Salvar exceção", async (d, _, req) => {
    const turnos = d.tipo === "turnos_especiais" ? turnosDosCampos(d, "esp-") : [];
    await excecaoAgenda(empresa, a.revisao, { ...d, turnos }, req);
    recarregar("Exceção atualizada.");
  });
  const lista = criar("ul");
  for (const data of a.excecoes) {
    const linha = criar("li", data.dia + " · " + data.motivo + " ");
    const editar = botao("Editar " + data.dia, "button");
    editar.onclick = () => {
      form.elements.dia.value = data.dia;
      form.elements.tipo.value = data.tipo;
      form.elements.motivo.value = data.motivo;
      for (const i of [1, 2]) {
        form.elements["esp-inicio" + i].value = formatarHora(data.turnos[i - 1]?.inicio);
        form.elements["esp-fim" + i].value = formatarHora(data.turnos[i - 1]?.fim);
      }
      form.elements.dia.focus();
    };
    linha.append(editar);
    lista.append(linha);
  }
  detalhes.append(lista, form);
  return detalhes;
}

export async function montarAgendaCg(empresa, recarregar) {
  const agenda = await lerAgenda(empresa);
  const painel = secao("Agenda de funcionamento", true);
  painel.append(criar("p", disponibilidade[agenda.efetivo]), semanal(empresa, agenda, recarregar));
  if (agenda.revisao) painel.append(intervencao(empresa, agenda, recarregar), excecoes(empresa, agenda, recarregar));
  else painel.append(criar("p", "Salve a agenda-base para aplicar comandos manuais ou exceções."));
  return painel;
}
