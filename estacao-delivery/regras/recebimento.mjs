export function opcoesRecebimento(capacidades, mesa) {
  if (mesa || !capacidades) return null;
  return { entrega: capacidades.entrega === true, retirada: capacidades.retirada === true };
}
