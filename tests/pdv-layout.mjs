import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join, resolve, sep } from "node:path";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const raiz = resolve(import.meta.dirname, "..");
const mime = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };
const servidor = createServer(async (req, res) => {
  try {
    const caminho = new URL(req.url, "http://localhost").pathname;
    const arquivo = resolve(raiz, "." + (caminho === "/" ? "/index.html" : caminho));
    assert.ok(arquivo.startsWith(raiz + sep));
    res.setHeader("Content-Type", mime[extname(arquivo)] || "application/octet-stream");
    res.end(await readFile(arquivo));
  } catch { res.writeHead(404).end(); }
});
const loja = { id: "loja-layout", nome: "Loja de ensaio", nome_pdv: "Loja de ensaio" };
const produto = { id: "produto-101", codigo: "101", nome: "Café de ensaio", preco_centavos: 1250, categoria: "Balcão" };
const porPeso = { id: "produto-peso", codigo: "202", nome: "Produto por peso", preco_centavos: 3000, categoria: "Balcão", vendido_por_peso: true };
const itens = [{ produto_id: produto.id, quantidade: 1, preco_centavos: 1250, nome: produto.nome }];
const pedido = { id: "pedido-501", comanda: "501", cliente: "Mesa de ensaio", estado: "novo", mesa: 5, total_centavos: 1250, itens };
const acerto = { pedido_id: "entrega-520", comanda: "520", cliente: "Entrega de ensaio", valor_centavos: 1250, metodo: "dinheiro" };
const ajuste = { id: "ajuste-1", comanda: "501", cliente: "Mesa de ensaio", operacao: "adicionar", quantidade: 1, produto_nome: produto.nome, motivo: "Ensaio" };
let pix;
let caixa;
const movimentos = [];
const chamadas = [];
const filas = [pedido, ...Array.from({ length: 22 }, (_, i) => ({ ...pedido, id: "fila-" + i, comanda: String(600 + i) }))];
const rpc = {
  abrir_caixa(dados) {
    caixa = { id: "caixa-layout", terminal_id: dados.p_terminal, abertura_centavos: dados.p_abertura, fechado_em: null };
    return caixa.id;
  },
  fechar_caixa(dados) {
    caixa = { ...caixa, contado_centavos: dados.p_contado, fechado_em: new Date().toISOString() };
    return true;
  },
  movimentar_caixa(dados) {
    movimentos.push({ tipo: dados.p_tipo, valor_centavos: dados.p_valor, meio: "dinheiro" });
    return true;
  },
  registrar_venda_com_desconto: () => 1050,
  fila_cozinha: () => filas,
  comandas_pendentes: () => [pedido],
  comandas_para_cancelar: () => ({
    gestor: false, historico: [],
    comandas: [{ ...pedido, iniciou_preparo: true, solicitacao: null }],
  }),
  solicitar_cancelamento_comanda: () => "pendente",
  acertos_entrega_pendentes: () => [acerto],
  ajustes_pendentes_caixa: () => [ajuste],
  pix_frente_disponivel: () => "sandbox",
  recebimentos_online_da_loja: () => ({ quantidade: 1, total_centavos: 900, frete_centavos: 0,
    pedidos: [{ comanda: "880", meio: "pix", valor_centavos: 900, confirmado_em: "2026-11-28T18:00:00Z", estado: "pronto" }] }),
};
const tabelas = {
  empresas: () => [loja],
  membros: () => [{ empresa_id: loja.id, papel: "gestor", vinculo_id: "gestor-layout" }],
  produtos: () => [produto, porPeso],
  terminais_pdv: () => [{ id: "terminal-1", nome: "Terminal 1" }],
  caixas: () => caixa ? [caixa] : [],
  movimentos_caixa: () => movimentos,
};
await new Promise(resolve => servidor.listen(0, "127.0.0.1", resolve));
const origem = "http://127.0.0.1:" + servidor.address().port;
const navegador = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await navegador.newPage({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
  const erros = [];
  page.on("pageerror", erro => erros.push(erro.message));
  page.setDefaultTimeout(9000);
  await page.route("**/*", (rota) => {
    const req = rota.request(), url = new URL(req.url());
    const nome = url.pathname.split("/").at(-1);
    if (url.origin === origem && url.pathname.startsWith("/api/")) {
      const dados = req.postDataJSON();
      chamadas.push({ nome, dados });
      if (dados.acao === "criar") pix = { id: dados.p_id, estado: "aguardando", valor: dados.p_total, teste: true,
        copiaECola: "pix-fixture", validadeMs: 180000, restanteMs: 180000 };
      if (dados.acao === "cancelar") {
        pix = undefined;
        return rota.fulfill({ json: { estado: "cancelado" } });
      }
      return rota.fulfill({ json: pix ?? null });
    }
    if (url.origin === origem) return rota.continue();
    if (url.origin !== "https://eyqxxlcmxlilgogxdcoq.supabase.co") return rota.abort();
    const dados = req.method() === "POST" ? req.postDataJSON() : null;
    chamadas.push({ nome, dados });
    const json = nome === "token" ? { user: { id: "gestor" }, access_token: "fixture", expires_in: 3600 }
      : (rpc[nome] ?? tabelas[nome])?.(dados) ?? [];
    return rota.fulfill({ json });
  });
  const capturar = async nome => {
    if (process.env.PDV_LAYOUT_CAPTURAS) await page.screenshot({ path: join(process.env.PDV_LAYOUT_CAPTURAS, nome + ".png") });
  };
  const id = nome => page.locator("#" + nome);
  const aberto = async nome => {
    await page.locator("#" + nome + ":modal").waitFor();
    await capturar(nome);
  };
  const fechar = async nome => {
    await page.keyboard.press("Escape");
    await id(nome).waitFor({ state: "hidden" });
  };
  const abrir = async nome => {
    await page.locator(`[data-pdv-abrir="${nome}"]`).click();
    await page.locator("#" + nome + ":modal").waitFor();
  };
  const semRolagem = async () => {
    await page.mouse.move(20, 170);
    await page.mouse.wheel(0, 1300);
    assert.ok(await page.evaluate(() => scrollY === 0 &&
      document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth));
  };
  await page.goto(origem + "/");
  await id("email").fill("gestor@example.test");
  await id("password").fill("fixture");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await id("aviso-pedidos-online-pdv").filter({ hasText: "23 pedidos" }).waitFor();
  await id("status").filter({ hasText: "Caixa fechado" }).waitFor();
  await semRolagem();
  await capturar("DEPOIS-DESKTOP-FECHADO");
  await abrir("pdv-painel-caixa");
  await id("amount").fill("10");
  await page.getByRole("button", { name: "Abrir caixa", exact: true }).click();
  await id("status").filter({ hasText: "Caixa aberto" }).waitFor();
  await id("pdv-painel-caixa").getByText("Caixa atualizado.").waitFor();
  await id("amount").fill("5");
  await page.getByRole("button", { name: "Suprimento" }).click();
  await id("balance").filter({ hasText: /15,00/ }).waitFor();
  await aberto("pdv-painel-caixa");
  await id("pdv-painel-caixa").locator("[data-pdv-fechar]").click();

  for (const [nome, evidencia] of [
    ["historico", /suprimento/i], ["recebimentos", /Pedido 880/], ["acertos", /Comanda 520/],
    ["ajustes", /Comanda 501/], ["cozinha", /Mesa de ensaio/], ["fila", /Comanda 501/],
  ]) {
    const painel = "pdv-painel-" + nome;
    await abrir(painel);
    await id(painel).getByText(evidencia).first().waitFor();
    await aberto(painel);
    if (nome === "acertos") {
      await id(painel).getByRole("button", { name: "Conferir acerto" }).click();
      await aberto("dialogo-acerto");
      await id("fechar-acerto").click();
    }
    if (nome === "ajustes") {
      await id(painel).getByRole("button", { name: "Resolver ajuste" }).click();
      await aberto("resolver-ajuste-caixa");
      await id("fechar-ajuste-caixa").click();
    }
    if (nome === "cozinha") {
      assert.ok(await id(painel).evaluate(el => {
        el.scrollTop = el.scrollHeight;
        return el.scrollTop > 0 && scrollY === 0;
      }));
    }
    await fechar(painel);
  }

  await page.keyboard.press("F9");
  await aberto("dialogo-produtos");
  await id("products").getByRole("button", { name: /Café de ensaio/ }).click();
  await id("dialogo-produtos").waitFor({ state: "hidden" });
  await id("cart").getByText(produto.nome).waitFor();
  await abrir("pdv-painel-itens");
  await id("pdv-painel-itens").getByRole("button", { name: "Remover uma unidade de " + produto.nome }).waitFor();
  await aberto("pdv-painel-itens");
  await fechar("pdv-painel-itens");
  await capturar("DEPOIS-DESKTOP-VENDA");

  await page.keyboard.press("F6");
  await id("valor-desconto").fill("2");
  assert.ok(await id("valor-desconto").evaluate(el => document.activeElement === el && el.form === null));
  await fechar("dialogo-pagamento");
  await page.keyboard.press("F3");
  await page.keyboard.press("1");
  await id("valor-recebido-frente").fill("20");
  await id("troco-frente").filter({ hasText: /9,50/ }).waitFor();
  await aberto("dialogo-pagamento");
  await page.keyboard.press("F4");
  await id("notice").filter({ hasText: "Venda registrada" }).waitFor();
  assert.equal(await id("cart").locator("tr").count(), 0);
  const vendas = chamadas.filter(c => c.nome === "registrar_venda_com_desconto");
  assert.equal(vendas.length, 1);
  assert.deepEqual(vendas[0].dados.p_itens, [{ produto_id: produto.id, quantidade: 1 }]);
  assert.equal(vendas[0].dados.p_caixa, "caixa-layout");
  assert.equal(vendas[0].dados.p_desconto, 200);
  assert.equal(vendas[0].dados.p_meio, "dinheiro");

  await page.keyboard.press("F7");
  await aberto("dialogo-comandas");
  await page.getByRole("button", { name: "Carregar comanda" }).click();
  await id("comanda-frente").filter({ hasText: "501" }).waitFor();
  if (await id("dialogo-pagamento").isVisible()) await fechar("dialogo-pagamento");
  await page.keyboard.press("F9");
  await id("products").getByRole("button", { name: /Produto por peso/ }).click();
  await aberto("dialogo-pesagem");
  await id("fechar-pesagem").click();
  await id("voltar-balcao").click();
  await id("abrir-cancelamentos-caixa").click();
  await aberto("dialogo-cancelamentos");
  await page.getByRole("button", { name: "Selecionar para cancelar" }).click();
  await id("motivo-cancelamento").fill("Confirmação do cliente");
  await page.getByRole("button", { name: "Solicitar autorização" }).click();
  await id("aviso-cancelamento").getByText(/Solicitação enviada ao gestor/).waitFor();
  assert.equal(chamadas.find(c => c.nome === "solicitar_cancelamento_comanda").dados.p_pedido, pedido.id);
  await id("fechar-cancelamentos").click();

  await id("search").fill(produto.codigo);
  await id("search").press("Enter");
  await page.keyboard.press("F3");
  await page.keyboard.press("2");
  await id("status-pix-frente").filter({ hasText: "Aguardando pagamento" }).waitFor();
  await aberto("pix-frente");
  await id("voltar-pix-frente").click();
  await id("retomar-pix-frente").click();
  await id("pix-frente").waitFor();
  await id("cancelar-pix-frente").click();
  await id("status-pix-frente").filter({ hasText: "Cobrança cancelada" }).waitFor();
  await id("voltar-pix-frente").click();
  await fechar("dialogo-pagamento");
  await abrir("pdv-painel-itens");
  await page.getByRole("button", { name: "Remover uma unidade de " + produto.nome }).click();
  await fechar("pdv-painel-itens");

  for (const tamanho of [{ width: 390, height: 844 }, { width: 360, height: 640 }, { width: 768, height: 560 }]) {
    await page.setViewportSize(tamanho);
    await semRolagem();
    assert.ok(await id("pdv-operacoes").evaluate(dock => {
      const visiveis = [...dock.querySelectorAll("button")].filter(el => getComputedStyle(el).display !== "none");
      return dock.getBoundingClientRect().bottom === innerHeight && visiveis.length === 15 &&
        visiveis.every(el => {
          const r = el.getBoundingClientRect();
          return r.x >= 0 && r.right <= innerWidth && r.y >= 0 && r.bottom <= innerHeight &&
            el.contains(document.elementFromPoint(r.x + r.width / 2, r.bottom - 3));
        });
    }), "Todas as ações disponíveis devem caber e estar clicáveis no rodapé");
    await capturar("DEPOIS-MOBILE-" + tamanho.width);
    await abrir("pdv-painel-manual");
    await id("pdv-painel-manual").getByText("F9 Produtos", { exact: true }).waitFor();
    assert.ok(await id("instalar-pwa").isVisible());
    await aberto("pdv-painel-manual");
    await fechar("pdv-painel-manual");
    await abrir("pdv-painel-caixa");
    assert.ok(await id("amount").isVisible());
    await fechar("pdv-painel-caixa");
  }
  assert.equal(await page.getByText("F9 Produtos", { exact: true }).filter({ visible: true }).count(), 1);
  await id("search").fill(produto.codigo);
  await id("search").press("Enter");
  await page.keyboard.press("F3");
  await page.keyboard.press("3");
  await id("finish").press("Enter");
  await id("dialogo-pagamento").waitFor({ state: "hidden" });
  assert.equal(chamadas.filter(c => c.nome === "registrar_venda_com_desconto").at(-1).dados.p_meio, "cartao");
  await abrir("pdv-painel-caixa");
  await id("amount").fill("15");
  await page.getByRole("button", { name: "Fechar caixa", exact: true }).click();
  await id("status").filter({ hasText: "Caixa fechado" }).waitFor();
  await id("closing").filter({ hasText: "Último fechamento" }).waitFor();
  await fechar("pdv-painel-caixa");
  assert.deepEqual(erros, []);
  console.log("PASS Chrome: abertura, suprimento e fechamento de caixa; todos os painéis; F9/F7/F6/F3/F4/Enter; Pix simulado; rodapé e Manual em quatro tamanhos sem rolagem da página.");
} finally {
  await navegador.close();
  await new Promise(resolve => servidor.close(resolve));
}
