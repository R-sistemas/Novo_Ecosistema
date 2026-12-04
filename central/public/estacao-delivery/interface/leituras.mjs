import { operar } from "../dados/ca.mjs";
import { bloco, formulario, grupo, node, paginacao, tabela } from "./componentes.mjs";

const rotulos = {
  "ed.cidade.criar": "Criar cidade", "ed.cidade.editar": "Editar cidade", "ed.vinculo.salvar": "Salvar vínculo",
  "ed.retirada.configurar": "Configurar retirada", "ed.ficha.aprovar": "Aprovar ficha", "ed.ficha.reprovar": "Reprovar ficha",
  "ed.preview.emitir": "Emitir prévia", "ed.publicacao.alterar": "Alterar publicação", "ed.agenda.salvar": "Salvar agenda",
  "ed.agenda.comando": "Comando CA", "ed.agenda.excecao": "Exceção de agenda"
};

function registrarDetalhe(a) {
  const pre = node("pre", JSON.stringify({ alvo: a.alvo, antes: a.antes, depois: a.depois }, null, 2));
  return grupo("Ver mudança", pre);
}

export async function trilha(ctx, pagina = 1) {
  const eventos = await operar("trilha", { pagina });
  return bloco("Auditoria da ED", tabela(["Data e hora", "Ação", "Autor", "Motivo", "Alteração"],
    eventos.slice(0, 25).map(a => [
      new Date(a.ocorrido_em).toLocaleString("pt-BR"), rotulos[a.acao] ?? a.acao, a.autor, a.motivo, registrarDetalhe(a)
    ]), "Nenhuma ação registrada."), paginacao(pagina, eventos.length > 25, p => ctx.voltar(c => trilha(c, p))));
}

export async function metricas(ctx, filtro) {
  const hoje = new Date();
  const inicio = new Date(hoje.getTime() - 6 * 86400000);
  const valores = filtro ?? { inicio: inicio.toISOString().slice(0, 10), fim: hoje.toISOString().slice(0, 10) };
  const linhas = await operar("metricas", valores);
  const { form } = formulario([
    ["Início UTC", { nome: "inicio", tipo: "date", valor: valores.inicio, required: "" }],
    ["Fim UTC", { nome: "fim", tipo: "date", valor: valores.fim, required: "" }]
  ], "Consultar", (dados) => {
    const dias = (Date.parse(dados.fim) - Date.parse(dados.inicio)) / 86400000;
    if (!Number.isFinite(dias) || dias < 0 || dias > 30) throw new Error("Informe um período de até 31 dias.");
    ctx.voltar(c => metricas(c, dados));
  });
  const nomeEvento = { visita_cidade: "Visita", escolha_cidade: "Escolha de cidade", troca_cidade: "Troca de cidade",
    clique_co: "Clique para o cardápio", pedido_atribuido: "Pedido atribuído" };
  const nomeOrigem = { vitrine: "Vitrine", direto: "Link direto" };
  return bloco("Métricas da ED", form, tabela(["Dia UTC", "Cidade", "Loja", "Evento", "Origem", "Total"],
    linhas.map(m => [m.dia, m.cidade, m.loja, nomeEvento[m.evento] ?? m.evento,
      nomeOrigem[m.origem] ?? "—", Number(m.contador).toLocaleString("pt-BR")]), "Nenhuma métrica no período."));
}
