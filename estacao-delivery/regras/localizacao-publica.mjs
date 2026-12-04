const radianos = graus => graus * Math.PI / 180;
const raioTerra = 6_371_000;
const raioSugestao = 5_000;

function distancia(a, b) {
  const lat = radianos(b.latitude - a.latitude);
  const lon = radianos(b.longitude - a.longitude);
  const arco = Math.sin(lat / 2) ** 2 +
    Math.cos(radianos(a.latitude)) * Math.cos(radianos(b.latitude)) * Math.sin(lon / 2) ** 2;
  return raioTerra * 2 * Math.asin(Math.sqrt(Math.min(arco, 1)));
}

function pontoValido(p) {
  return Number.isFinite(p.latitude) && Math.abs(p.latitude) <= 90 &&
    Number.isFinite(p.longitude) && Math.abs(p.longitude) <= 180;
}

export function sugerirCidade(cidades, posicao) {
  const { accuracy } = posicao;
  if (!pontoValido(posicao) || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > raioSugestao) return null;
  const proximas = cidades.filter(pontoValido)
    .map(cidade => ({ cidade, metros: distancia(posicao, cidade) }))
    .filter(perto => perto.metros - accuracy <= raioSugestao);
  if (proximas.length !== 1 || proximas[0].metros + accuracy > raioSugestao) return null;
  return proximas[0].cidade;
}
