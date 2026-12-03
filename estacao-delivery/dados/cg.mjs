import { executar, executarApi } from "../../supabase-pdv.mjs";

export const contextoCg = (empresa, signal) => executar("ed_cg_contexto", { p_empresa: empresa }, signal);
export const lerFicha = empresa => executar("ed_cg_ficha", { p_empresa: empresa });
export const salvarFicha = (empresa, base, dados, enviar, requisicao) => executar("ed_cg_salvar_ficha", {
  p_empresa: empresa, p_base: base, p_dados: dados, p_enviar: enviar, p_requisicao: requisicao
});
export const lerAgenda = empresa => executar("ed_cg_agenda", { p_empresa: empresa });
export const salvarAgenda = (empresa, revisao, fuso, mensagem, turnos, requisicao) => executar("ed_salvar_agenda", {
  p_empresa: empresa, p_revisao: revisao, p_fuso: fuso, p_mensagem: mensagem, p_turnos: turnos,
  p_central: false, p_requisicao: requisicao
});
export const comandoAgenda = (empresa, revisao, dados, requisicao) => executar("ed_cg_comando", {
  p_empresa: empresa, p_revisao: revisao, p_modo: dados.modo, p_inicio: dados.inicio,
  p_fim: dados.fim, p_motivo: dados.motivo, p_requisicao: requisicao
});
export const excecaoAgenda = (empresa, revisao, dados, requisicao) => executar("ed_cg_excecao", {
  p_empresa: empresa, p_revisao: revisao, p_dia: dados.dia, p_tipo: dados.tipo,
  p_turnos: dados.turnos, p_motivo: dados.motivo, p_requisicao: requisicao
});

export const lerMidia = (empresa, chave) => executarApi("foto-cardapio?ed_midia=1", { empresa, chave });
export async function enviarMidia(empresa, arquivo) {
  if (arquivo.size > 2 * 1024 * 1024) throw new Error("Escolha uma imagem de até 2 MB.");
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  let binario = "";
  for (let i = 0; i < bytes.length; i += 16384) binario += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return executarApi("foto-cardapio?ed_midia=1", { empresa, imagem: btoa(binario) });
}
