export const enderecoCampos = [
  ["Logradouro", "logradouro"], ["Número", "numero"], ["Complemento", "complemento"],
  ["Bairro", "bairro"], ["Município", "cidade"], ["UF", "uf"], ["CEP", "cep"]
];

const estados = new Map([
  ["rascunho", "Rascunho"], ["enviada", "Enviada para aprovação"], ["aprovada", "Aprovada"],
  ["reprovada", "Reprovada"], ["substituida", "Substituída"]
]);

export function statusFicha(ficha, suspensa) {
  const pendente = estados.get(ficha.estado) ?? "Sem ficha";
  const publicado = ficha.publicada == null ? "Sem revisão publicada"
    : "Revisão " + ficha.publicada + (ficha.publicacao === "publicada" ? " aprovada e publicada" : " despublicada");
  return { pendente, publicado, suspensa };
}

export function dadosFicha(valores, midias) {
  const endereco = Object.fromEntries(enderecoCampos.map(([, k]) => [k, valores["end_" + k].trim()]).filter(([, v]) => v));
  if (Object.keys(endereco).length) {
    if (endereco.cep) endereco.cep = endereco.cep.replace(/[\s-]/g, "");
    if (endereco.uf) endereco.uf = endereco.uf.toUpperCase();
    if (enderecoCampos.some(([, k]) => k !== "complemento" && !endereco[k]))
      throw new Error("Preencha o endereço comercial completo ou deixe todos os campos vazios.");
  }
  const telefone = valores.telefone.trim() || null;
  const whatsapp = valores.whatsapp.trim() || null;
  if ([telefone, whatsapp].filter(Boolean).some(n => !/^\+[1-9][0-9]{7,14}$/.test(n)))
    throw new Error("Informe números no formato internacional, como +5562999999999.");
  if (valores.exibir_telefone && !telefone) throw new Error("Informe o telefone antes de solicitar a exibição.");
  if (whatsapp && !valores.autoriza_whatsapp)
    throw new Error("Confirme que o WhatsApp foi autorizado para suporte pós-pedido antes de solicitar a revisão.");
  return { nome: valores.nome.trim(), segmento: valores.segmento, bairro: valores.bairro.trim(),
    descricao: valores.descricao.trim(), endereco: Object.keys(endereco).length ? endereco : null,
    telefone, exibir_telefone: Boolean(valores.exibir_telefone), whatsapp, ...midias };
}
