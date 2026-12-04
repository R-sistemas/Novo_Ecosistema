const sw = navigator.serviceWorker;
if (sw && location.pathname === "/") {
  void sw.register("/ed-sw.js", {scope:"/"}).then(async () => {
    const registro = await sw.ready;
    const nome = document.documentElement.dataset.edCidadeEscolhida;
    if (nome) registro.active?.postMessage({tipo:"cidade",nome});
  }).catch(() => {});
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && navigator.onLine) location.reload();
  });
  addEventListener("pageshow", e => {
    if (e.persisted && navigator.onLine) location.reload();
  });
}
