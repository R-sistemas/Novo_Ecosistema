import { operar } from "../dados/ca.mjs";
import { bloco, botao, formulario, node, paginacao, tabela } from "./componentes.mjs";

export async function fichas(ctx, filtro = { cidade: null, pagina: 1 }) {
  const [lista, cidades] = await Promise.all([operar("envios", filtro), operar("cidades")]);
  const { form } = formulario([
    ["Cidade", { nome: "cidade", opcoes: [["", "Todas"], ...cidades.map(c => [c.id, c.nome_exibicao])], valor: filtro.cidade }]
  ], "Filtrar", dados => ctx.voltar(c => fichas(c, { cidade: dados.cidade || null, pagina: 1 })));
  return bloco("Fichas enviadas", form, tabela(["Loja", "Cidade", "Segmento", "Revisão", "Ação"],
    lista.slice(0, 25).map(linha => [linha.nome, linha.cidade, linha.segmento, linha.ficha,
      botao("Abrir prévia", async evento => {
        const b = evento.currentTarget;
        b.disabled = true;
        try {
          const token = await operar("emitirPrevia", { empresa: linha.empresa_id, ficha: linha.ficha });
          ctx.irPrevia(token);
        } catch (erro) {
          ctx.aviso(erro.message);
        } finally {
          b.disabled = false;
        }
      })]), "Nenhuma ficha enviada."), paginacao(filtro.pagina, lista.length > 25,
    pagina => ctx.voltar(c => fichas(c, { ...filtro, pagina }))));
}

async function imagens(dados, token) {
  const elementos = [];
  for (const [tipo, nome] of [["logo", "Logotipo"], ["foto", "Foto da loja"]]) {
    if (!dados[tipo]) continue;
    const { imagem } = await operar("midiaPrevia", { token, tipo });
    elementos.push(node("img", null, { src: "data:image/webp;base64," + imagem,
      alt: nome + " da ficha", style: "max-width:100%;max-height:180px;object-fit:contain" }));
  }
  return elementos;
}

export async function previa(ctx, token) {
  const dados = await operar("previa", { token });
  const midias = await imagens(dados, token);
  const ficha = [dados.bairro, dados.descricao, dados.telefone && "Telefone público · " + dados.telefone,
    dados.whatsapp_pos_pedido && "WhatsApp solicitado para pós-pedido · " + dados.whatsapp_pos_pedido]
    .filter(Boolean).map(texto => node("p", texto));
  const alvo = { empresa: dados.empresa, ficha: dados.ficha, publicacao: dados.publicacao };
  const aprovar = formulario([], "Aprovar e publicar", async (_, requisicao) => {
    await operar("aprovar", { ...alvo, requisicao });
    ctx.sairPrevia("Ficha aprovada para publicação.");
  });
  const reprovar = formulario([
    ["Motivo da reprovação", { nome: "motivo", tipo: "textarea", required: "", maxlength: 240 }]
  ], "Reprovar ficha", async (valores, requisicao) => {
    await operar("reprovar", { ...alvo, motivo: valores.motivo, requisicao });
    ctx.sairPrevia("Ficha reprovada.");
  });
  const recibo = node("p", "Revisão " + dados.ficha + " · expira às " +
    new Date(dados.expira_em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }), { class: "suave" });
  return bloco("Prévia da ficha", node("h3", dados.nome), node("p", dados.segmento), ...ficha, ...midias, recibo,
    botao("Voltar às fichas", () => ctx.sairPrevia()), aprovar.form, reprovar.form);
}
