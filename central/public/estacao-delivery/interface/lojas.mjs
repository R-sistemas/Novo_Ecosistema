import { operar } from "../dados/ca.mjs";
import { agenda } from "./agenda.mjs";
import { bloco, botao, formulario, grupo, node, paginacao, tabela } from "./componentes.mjs";

function associar(ctx, loja, lista) {
  const eleicoes = [["", "Selecione"], ...lista.filter(c => c.estado !== "arquivada").map(c => [c.id, c.nome_exibicao])];
  const { form } = formulario([
    ["Cidade da loja", { nome: "cidade", opcoes: eleicoes, valor: loja.cidade_id, required: "" }],
    ["Setor (opcional)", { nome: "setor", valor: loja.setor, pattern: "[a-z0-9]+(?:-[a-z0-9]+)*", maxlength: 63 }],
    ["Slug público", { nome: "slug", valor: loja.slug, pattern: "[a-z0-9]+(?:-[a-z0-9]+)*", maxlength: 63, required: "" }]
  ], "Salvar vínculo", async (dados, requisicao) => {
    await operar("vincular", { empresa: loja.empresa_id, origem: loja.cidade_id, cidade: dados.cidade,
      setor: dados.setor || null, slug: dados.slug, revisao: loja.revisao, requisicao });
    ctx.voltar(c => detalhe(c, { ...loja, cidade_id: dados.cidade }), "Vínculo salvo.");
  });
  return grupo("Vínculo da loja", form);
}

function retirada(loja, salvo) {
  const r = loja.retirada;
  const { form } = formulario([
    ["Endereço de retirada", { nome: "endereco", valor: r.endereco, required: "", minlength: 8, maxlength: 300 }],
    ["Verifiquei o endereço com o estabelecimento", { nome: "validado", tipo: "checkbox", required: "" }]
  ], "Salvar endereço validado", async (dados, requisicao) => {
    await operar("retirada", { empresa: loja.id, revisao: r.revisao, habilitar: r.habilitada,
      endereco_validado: dados.endereco.trim(), requisicao });
    salvo("Endereço validado.");
  });
  const ajuste = formulario([], r.habilitada ? "Desabilitar retirada" : "Habilitar retirada", async (_, requisicao) => {
    await operar("retirada", { empresa: loja.id, revisao: r.revisao, habilitar: !r.habilitada,
      endereco_validado: null, requisicao });
    salvo(r.habilitada ? "Retirada desabilitada." : "Retirada habilitada.");
  });
  ajuste.submit.disabled = !r.endereco && !r.habilitada;
  return grupo("Retirada", node("p", r.habilitada ? "Retirada habilitada." : "Entrega por padrão."),
    !r.endereco ? node("p", "Valide o endereço para habilitar a retirada.", { class: "suave" }) :
      node("p", "Endereço validado em " + new Date(r.validado_em).toLocaleDateString("pt-BR"), { class: "suave" }),
    form, ajuste.form);
}

function publicacao(loja, salvo) {
  const p = loja.publicacao;
  if (!p.ficha) return grupo("Publicação", node("p", "Aguardando aprovação da ficha."));
  const suspensa = ["bloqueada_total", "bloqueada_parcial"].includes(loja.licenca);
  const estado = p.estado === "publicada" ? "despublicada" : "publicada";
  const { form, submit } = formulario([
    ["Motivo", { nome: "motivo", required: "", maxlength: 240 }]
  ], estado === "publicada" ? "Publicar na ED" : "Despublicar da ED", async (dados, requisicao) => {
    await operar("publicar", { empresa: loja.id, revisao: p.revisao, estado, motivo: dados.motivo, requisicao });
    salvo("Publicação atualizada.");
  });
  submit.disabled = estado === "publicada" && !p.valida;
  return grupo("Publicação", node("p", p.estado === "publicada" ? "Publicada na ED." : "Despublicada da ED."),
    ...(suspensa ? [node("p", "Licenciamento suspenso. A loja fica indisponível na ED.")] : []),
    ...(!p.valida ? [node("p", "O endereço atual precisa de nova aprovação.", { class: "suave" })] : []), form);
}

async function detalhe(ctx, registro) {
  const voltar = botao("Voltar às lojas", () => ctx.voltar(lojas));
  const detalheAtual = c => detalhe(c, registro);
  const salvo = aviso => ctx.voltar(detalheAtual, aviso);
  if (!registro.cidade_id) {
    const lista = await operar("cidades");
    return bloco(registro.nome, voltar, associar(ctx, registro, lista));
  }
  const dados = await operar("loja", { empresa: registro.empresa_id, cidade: registro.cidade_id });
  const lista = ctx.tem("ed.vinculo.gerir") ? await operar("cidades") : [];
  const licenca = ["bloqueada_total", "bloqueada_parcial"].includes(dados.licenca)
    ? "Suspensa no licenciamento" : "Sem suspensão no licenciamento";
  const secoes = [voltar, node("p", licenca, { class: "suave" })];
  if (ctx.tem("ed.vinculo.gerir")) secoes.push(associar(ctx, { ...registro, setor: dados.setor, slug: dados.slug, revisao: dados.vinculo }, lista));
  if (dados.retirada && ctx.tem("ed.retirada.gerir")) secoes.push(retirada(dados, salvo));
  if (dados.publicacao && ctx.tem("ed.publicacao.gerir")) secoes.push(publicacao(dados, salvo));
  if (dados.agenda && ctx.tem("ed.agenda.intervir")) secoes.push(agenda(dados, salvo));
  return bloco(dados.nome, ...secoes);
}

export async function lojas(ctx, filtro = { busca: "", cidade: null, pagina: 1 }) {
  const [lista, cidades] = await Promise.all([operar("lojas", filtro), operar("cidades")]);
  const buscar = formulario([
    ["Buscar estabelecimento", { nome: "busca", tipo: "search", maxlength: 100, valor: filtro.busca }],
    ["Cidade", { nome: "cidade", opcoes: [["", "Todas"], ...cidades.map(c => [c.id, c.nome_exibicao])], valor: filtro.cidade }]
  ], "Buscar", dados => ctx.voltar(c => lojas(c, { busca: dados.busca, cidade: dados.cidade || null, pagina: 1 })));
  const nomes = new Map(cidades.map(c => [c.id, c.nome_exibicao]));
  return bloco("Estabelecimentos", buscar.form, tabela(["Loja", "Cidade", "Caminho", "Ação"], lista.slice(0, 25).map(loja => [
    loja.nome, nomes.get(loja.cidade_id) ?? "Sem vínculo",
    loja.slug ? "/" + [loja.setor, loja.slug].filter(Boolean).join("/") : "—",
    botao("Abrir " + loja.nome, () => ctx.voltar(c => detalhe(c, loja)))
  ]), "Nenhum estabelecimento encontrado."), paginacao(filtro.pagina, lista.length > 25,
    pagina => ctx.voltar(c => lojas(c, { ...filtro, pagina }))));
}
