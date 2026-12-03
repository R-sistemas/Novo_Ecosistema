import { operar } from "../dados/ca.mjs";
import { bloco, botao, formulario, grupo, node } from "./componentes.mjs";

export const estados = [["rascunho", "Rascunho"], ["habilitada", "Habilitada"], ["arquivada", "Arquivada"]];
const nome = valor => ({ nome: "nome", valor, maxlength: 100 });

function cadastro(ctx) {
  const painel = formulario([
    ["Código do município no IBGE", { nome: "ibge", inputmode: "numeric", pattern: "[1-9][0-9]{6}", required: "" }],
    ["Nome de exibição", nome()],
    ["Alias da cidade", { nome: "alias", pattern: "[a-z0-9]+(?:-[a-z0-9]+)*", maxlength: 63, required: "" }]
  ], "Criar cidade", async (dados, requisicao) => {
    await operar("criarCidade", { ...dados, ibge: Number(dados.ibge), nome: dados.nome.trim() || null, requisicao });
    ctx.voltar(cidades, "Cidade criada em rascunho.");
  });
  painel.form.elements.nome.disabled = true;
  painel.form.elements.alias.disabled = true;
  painel.submit.disabled = true;
  const info = node("p", "", { role: "status", class: "suave" });
  const consulta = botao("Consultar IBGE", async () => {
    const codigo = painel.form.elements.ibge.value.trim();
    if (!painel.form.elements.ibge.reportValidity()) return;
    consulta.disabled = true;
    try {
      const municipio = await operar("ibge", { ibge: Number(codigo) });
      if (codigo !== painel.form.elements.ibge.value.trim()) return;
      info.textContent = municipio.nome_ibge + " · " + municipio.uf;
      painel.form.elements.nome.value = municipio.nome_ibge;
      painel.form.elements.nome.disabled = painel.form.elements.alias.disabled = painel.submit.disabled = false;
    } catch (erro) {
      info.textContent = erro.message;
    } finally {
      consulta.disabled = false;
    }
  });
  painel.form.elements.ibge.oninput = () => {
    info.textContent = "";
    painel.form.elements.nome.disabled = painel.form.elements.alias.disabled = painel.submit.disabled = true;
  };
  painel.form.elements.ibge.closest("label").after(consulta, info);
  return grupo("Nova cidade", painel.form);
}

export async function cidades(ctx) {
  const lista = await operar("cidades");
  const editar = ctx.tem("ed.cidade.gerir");
  const itens = lista.map(c => {
    const estado = estados.find(([id]) => id === c.estado)?.[1];
    const titulo = c.nome_exibicao + " · " + estado;
    const detalhes = node("p", [c.nome_ibge ?? c.nome_exibicao, c.uf, c.municipio_ibge, c.alias].filter(Boolean).join(" · "), { class: "suave" });
    if (!editar) return grupo(titulo, detalhes);
    const { form } = formulario([
      ["Nome de exibição", { ...nome(c.nome_exibicao), required: "" }],
      ["Estado", { nome: "estado", opcoes: estados, valor: c.estado }]
    ], "Salvar cidade", async (dados, requisicao) => {
      await operar("editarCidade", { ...dados, cidade: c.id, revisao: c.revisao, requisicao });
      ctx.voltar(cidades, "Cidade atualizada.");
    });
    return grupo(titulo, detalhes, form);
  });
  return bloco("Cidades", ...[editar && cadastro(ctx), ...itens,
    !lista.length && node("p", "Nenhuma cidade habilitada para administração.", { class: "suave" })].filter(Boolean));
}
