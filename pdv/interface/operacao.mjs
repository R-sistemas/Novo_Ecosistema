export function configurarOperacao({ el }) {
  let ocupado = false;
  async function operar(acao) {
    if (ocupado) return;
    ocupado = true;
    const operacao = el("operacao");
    const aviso = el("notice");
    operacao.inert = true;
    try {
      aviso.textContent = await acao();
    } catch (erro) {
      aviso.textContent = erro.message;
    } finally {
      ocupado = false;
      operacao.inert = false;
    }
  }
  return { operar, ocupado: () => ocupado };
}
