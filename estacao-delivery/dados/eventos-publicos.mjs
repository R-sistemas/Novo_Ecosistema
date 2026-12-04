export function contarEvento(tipo, dimensao = {}) {
  const url = "/_ed/evento";
  const body = JSON.stringify({ tipo, ...dimensao });
  try {
    if (navigator.sendBeacon?.(url, new Blob([body], { type: "application/json" }))) return;
  } catch { /* A alternativa mantém a navegação. */ }
  void fetch(url, { method: "POST", keepalive: true, credentials: "omit", referrerPolicy: "no-referrer",
    headers: { "Content-Type": "application/json" }, body }).catch(() => {});
}

export async function reservarOrigem(dados) {
  try {
    const resposta = await fetch("/_ed/origem", { method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(dados), signal: AbortSignal.timeout(1600) });
    return resposta.status;
  } catch { /* A atribuição é opcional para a admissão. */ }
}
