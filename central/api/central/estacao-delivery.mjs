import { erroApi, iniciar, supabase, tokenDe, uuid } from "../../lib/supabase.mjs";
import { municipioIbge } from "../../lib/estacao-delivery-ibge.mjs";

import { carregarImagemPrevia } from "../../lib/estacao-delivery-midia.mjs";

const operacoes = {
  contexto: ["ed_ca_contexto"],
  cidades: ["ed_ca_cidades"],
  editarCidade: ["ed_ca_editar_cidade", "cidade", "revisao", "nome", "estado", "requisicao"],
  lojas: ["ed_ca_lojas", "busca", "cidade", "pagina"],
  loja: ["ed_ca_loja", "empresa", "cidade"],
  vincular: ["ed_ca_vincular", "empresa", "origem", "cidade", "setor", "slug", "revisao", "requisicao"],
  retirada: ["ed_ca_configurar_retirada", "empresa", "revisao", "habilitar", "endereco_validado", "requisicao"],
  envios: ["ed_ca_envios", "cidade", "pagina"],
  emitirPrevia: ["ed_ca_emitir_preview", "empresa", "ficha"],
  previa: ["ed_ca_ler_preview", "token"],
  midiaPrevia: ["ed_ca_ler_preview", "token"],
  aprovar: ["ed_ca_aprovar_ficha", "empresa", "ficha", "publicacao", "requisicao"],
  reprovar: ["ed_ca_reprovar", "empresa", "ficha", "publicacao", "motivo", "requisicao"],
  publicar: ["ed_ca_publicar", "empresa", "revisao", "estado", "motivo", "requisicao"],
  agenda: ["ed_salvar_agenda", "empresa", "revisao", "fuso", "mensagem", "turnos", "central", "requisicao"],
  comando: ["ed_ca_comando", "empresa", "revisao", "modo", "inicio", "fim", "motivo", "requisicao"],
  excecao: ["ed_ca_excecao", "empresa", "revisao", "dia", "tipo", "turnos", "motivo", "requisicao"],
  trilha: ["ed_ca_trilha", "pagina"],
  metricas: ["ed_ca_metricas", "inicio", "fim"]
};

const rpc = (nome, token, dados, apikey) => supabase("/rest/v1/rpc/" + nome, { token, dados, apikey });
const codigos = { P0002: 404, "42501": 403, "23505": 409, "40001": 409, "40P01": 409,
  "22023": 400, "22007": 400, "22P02": 400, "23514": 400, "23502": 400, "23503": 409 };

async function retornar(res, resposta, previa = false) {
  const corpo = await resposta.json();
  if (resposta.ok) return res.status(200).json(corpo);
  const status = codigos[corpo?.code] ?? resposta.status;
  if (previa && (status === 403 || status === 404)) return res.status(404).json({ erro: "Prévia indisponível." });
  return erroApi(res, status);
}

async function cidade(res, token, acao, dados) {
  const { ibge, nome, alias, requisicao } = dados;
  if (!Number.isInteger(ibge) || ibge < 1000000 || ibge > 9999999) return erroApi(res, 400);
  if (acao === "criarCidade" && (!uuid.test(requisicao ?? "") ||
      typeof alias !== "string" || alias.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(alias) ||
      (nome !== null && (typeof nome !== "string" || nome.length > 100)))) return erroApi(res, 400);
  const autorizado = await rpc("ed_ca_cidade_autor", token, {});
  if (!autorizado.ok) return retornar(res, autorizado);
  const municipio = await municipioIbge(ibge);
  if (!municipio) return res.status(404).json({ erro: "Município não encontrado no IBGE." });
  if (acao === "ibge") return res.status(200).json(municipio);
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!chave) return erroApi(res, 503);
  const autor = await autorizado.json();
  return retornar(res, await rpc("ed_servico_criar_cidade", "Bearer " + chave, {
    p_autor: autor, p_ibge: ibge, p_uf: municipio.uf, p_nome_ibge: municipio.nome_ibge,
    p_nome: nome, p_alias: alias, p_requisicao: requisicao
  }, chave));
}

export default async function estacaoDelivery(req, res) {
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (!iniciar(req, res, ["POST"])) return;
  const token = tokenDe(req);
  if (!token) return erroApi(res, 401);
  const { acao, dados } = req.body ?? {};
  if (!dados || typeof dados !== "object" || Array.isArray(dados)) return erroApi(res, 400);
  try {
    if (acao === "ibge" || acao === "criarCidade") return await cidade(res, token, acao, dados);
    if (!Object.hasOwn(operacoes, acao)) return erroApi(res, 400);
    const [nome, ...campos] = operacoes[acao];
    const previa = acao === "previa" || acao === "midiaPrevia";
    if (previa && (typeof dados.token !== "string" || !/^[a-f0-9]{64}$/.test(dados.token)))
      return res.status(404).json({ erro: "Prévia indisponível." });
    const parametros = Object.fromEntries(campos.map(campo => ["p_" + campo, dados[campo] ?? null]));
    if (acao === "agenda") parametros.p_central = true;
    const resposta = await rpc(nome, token, parametros);
    if (acao === "midiaPrevia" && resposta.ok) return await carregarImagemPrevia(res, await resposta.json(), dados.tipo);
    return await retornar(res, resposta, previa);
  } catch {
    return erroApi(res, 503);
  }
}
