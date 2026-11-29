import { vigiaDaLoja } from "../regras/contexto-loja.mjs";
import { configurarLicencaPdv } from "./licenca.mjs";
import { carregarDadosPdv } from "../dados/atualizar.mjs";
import { mapearMovimentos } from "../regras/movimentos.mjs";
import { saldo } from "../../caixa.mjs";

export function configurarAtualizacao(ctx) {
  const { el, estado, pixFrente, renderizar, carregarRecebimentosOnline } = ctx;

  const atualizarLicenca = configurarLicencaPdv({ el, estado, renderizar });

  async function atualizar() {
    void atualizarLicenca();
    const empresa = el("empresa").value;
    if (!empresa) return;
    const vigente = vigiaDaLoja(el("empresa"));
    const terminalAnterior = el("terminal-pdv").value;
    const { catalogo, caixas, configuracao, terminais, pixDisponivel, registros } = await carregarDadosPdv({
      empresa,
      usuario: ctx.usuario(),
    });
    if (!vigente()) return;
    if (!configuracao.length) throw Object.assign(new Error("Acesso à loja indisponível."), {status:403});
    const nomePdv = configuracao[0].nome_pdv ?? configuracao[0].nome;
    el("nome-pdv-exibido").textContent = nomePdv;
    ctx.setAmbientePixFrente(pixDisponivel);
    const caixa = caixas[0];
    el("terminal-pdv").replaceChildren(...terminais.map((t) => new Option(t.nome, t.id)));
    if (caixa && !caixa.fechado_em && !terminais.some((t) => t.id === caixa.terminal_id)) {
      el("terminal-pdv").add(new Option("Caixa do turno atual", caixa.terminal_id ?? ""));
    }
    el("terminal-pdv").value =
      caixa && !caixa.fechado_em
        ? (caixa.terminal_id ?? "")
        : terminais.some((t) => t.id === terminalAnterior)
          ? terminalAnterior
          : (terminais[0]?.id ?? "");
    ctx.setProdutos(catalogo.map((p) => ({ ...p, preco: Number(p.preco_centavos) })));
    const movimentos = mapearMovimentos(registros);
    const sessao = caixa && {
      id: caixa.id,
      abertura: Number(caixa.abertura_centavos),
      movimentos,
    };
    estado.sessao = caixa && !caixa.fechado_em ? sessao : null;
    estado.fechamentos = caixa?.fechado_em
      ? [
          {
            esperado: saldo(sessao),
            contado: Number(caixa.contado_centavos),
            movimentos,
          },
        ]
      : [];
    renderizar();
    void carregarRecebimentosOnline();
    if (estado.sessao)
      await pixFrente.recuperar().catch((erro) => {
        if (vigente()) el("notice").textContent = erro.message;
      });
  }

  return atualizar;
}
