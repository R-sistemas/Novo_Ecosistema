import { listar, executar } from "../../supabase-pdv.mjs";

export async function carregarDadosPdv({ empresa, usuario }) {
  const [catalogo, caixas, configuracao, terminais, pixDisponivel] = await Promise.all([
    listar("produtos?ativo=eq.true&empresa_id=eq." + empresa +
      "&order=nome&select=id,codigo,nome,preco_centavos,categoria,vendido_por_peso"),
    listar("caixas?empresa_id=eq." + empresa + "&operador_id=eq." + usuario + "&order=aberto_em.desc&limit=1"),
    listar("empresas?select=nome,nome_pdv&id=eq." + empresa),
    listar("terminais_pdv?select=id,nome&empresa_id=eq." + empresa + "&operador_id=eq." + usuario + "&order=nome"),
    executar("pix_frente_disponivel", { p_empresa: empresa }),
  ]);
  const caixa = caixas[0];
  const registros = caixa ? await listar("movimentos_caixa?caixa_id=eq." + caixa.id + "&order=criado_em.asc") : [];
  return { catalogo, caixas, configuracao, terminais, pixDisponivel, registros };
}
