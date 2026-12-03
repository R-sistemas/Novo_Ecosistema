import { chamarCentral } from "../../dados/central.mjs";

export function operar(acao, dados = {}) {
  return chamarCentral("estacao-delivery", "POST", { acao, dados });
}
