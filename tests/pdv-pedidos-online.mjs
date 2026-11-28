import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { setTimeout as aguardar } from "node:timers/promises";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const raiz = path.resolve(process.argv[2] || ".");
const mime = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css" };
const servidor = http.createServer(async (req, res) => {
  const arquivo = path.resolve(raiz, "." + new URL(req.url, "http://localhost").pathname);
  try {
    assert.ok(arquivo.startsWith(raiz + path.sep));
    const corpo = await fs.readFile(arquivo);
    res.setHeader("Content-Type", mime[path.extname(arquivo)] || "application/octet-stream");
    res.end(corpo);
  } catch { res.writeHead(404).end(); }
});

const lojas = ["empresa-a", "empresa-b"];
const pedido = (id, cliente, outros = {}) => ({
  id, cliente, comanda: id, estado: "novo", total_centavos: 900, itens: [], ...outros
});
const filas = new Map(lojas.map(empresa => [empresa, []]));
let falha = false, travarA = false, atrasada, ultimoPedidoA;
let aberto = false;
let consultas = 0;

await new Promise(resolve => servidor.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch({ headless: true, channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const erros = [];
  page.on("pageerror", erro => erros.push(erro.message));
  await page.route("https://eyqxxlcmxlilgogxdcoq.supabase.co/**", async rota => {
    const requisicao = rota.request(), url = new URL(requisicao.url());
    const nome = url.pathname.split("/").at(-1);
    if (nome === "fila_cozinha") {
      consultas++;
      assert.equal(requisicao.headers().authorization, "Bearer token-teste");
      const empresa = requisicao.postDataJSON().p_empresa;
      assert.ok(lojas.includes(empresa));
      if (falha) return rota.abort("internetdisconnected");
      if (empresa === lojas[0] && travarA) {
        travarA = false;
        return new Promise(resolve => {
          atrasada = async () => {
            await rota.fulfill({ json: [pedido("0", "Resposta antiga A")] }).catch(() => {});
            resolve();
          };
        });
      }
      if (empresa === lojas[0]) ultimoPedidoA = consultas;
      return rota.fulfill({ json: filas.get(empresa) });
    }
    let json = [];
    if (url.pathname.includes("/auth/")) json = { access_token: "token-teste", refresh_token: "refresh-teste", expires_in: 3600, user: { id: "vendedor" } };
    else if (nome === "empresas") json = lojas.map(id => ({ id, nome: id, nome_pdv: id }));
    else if (nome === "membros") json = lojas.map(empresa_id => ({ empresa_id, papel: "vendas", vinculo_id: empresa_id }));
    else if (nome === "produtos") json = [{ id: "produto", codigo: "101", nome: "Produto teste",
      preco_centavos: 1250, categoria: "Produtos", vendido_por_peso: false }];
    else if (nome === "terminais_pdv") json = [{ id: "terminal", nome: "Caixa teste" }];
    else if (nome === "abrir_caixa") { aberto = true; json = "caixa-teste"; }
    else if (nome === "caixas" && aberto) json = [{ id: "caixa-teste", terminal_id: "terminal", abertura_centavos: 1000, fechado_em: null }];
    else if (nome === "pix_frente_disponivel") json = false;
    else if (nome === "registrar_venda_com_desconto") json = 1250;
    return rota.fulfill({ json });
  });
  await page.goto(`http://127.0.0.1:${servidor.address().port}/index.html?empresa_id=${lojas[0]}`);
  await page.locator("#login:not([inert])").waitFor();
  await page.locator("#email").fill("vendedor@example.test");
  await page.locator("#password").fill("senha-teste");
  await page.locator("#login button").click();
  const aviso = page.locator("#aviso-pedidos-online-pdv");
  const linhas = page.locator("#lista-pedidos-online-pdv li");
  await aviso.filter({ hasText: "Nenhum pedido online" }).waitFor();
  assert.ok(await page.locator(".pdv-superficie > section").first().getByRole("heading", { name: "Pedidos online" }).isVisible());
  await page.locator('[data-pdv-abrir="pdv-painel-caixa"]').click();
  await page.locator("#amount").fill("10");
  await page.getByRole("button", { name: "Abrir caixa", exact: true }).click();
  await page.locator("#status").filter({ hasText: "Caixa aberto" }).waitFor();
  await page.locator("#pdv-painel-caixa [data-pdv-fechar]").click();
  await page.locator("#abrir-produtos").click();
  await page.locator("#products button").filter({ hasText: "Produto teste" }).click();
  const carrinho = page.locator("#cart");
  await carrinho.filter({ hasText: "Produto teste" }).waitFor();
  const venda = await carrinho.innerText();
  await page.evaluate(() => { window.marcadorSemReload = true; });

  const primeiro = pedido("11", "Pedido inicial A");
  filas.set(lojas[0], [primeiro, primeiro, pedido("ad", "Adicional A", { adicional: true })]);
  await linhas.filter({ hasText: "Pedido inicial A" }).waitFor({ timeout: 9000 });
  assert.equal(await linhas.count(), 1);
  assert.equal(await carrinho.innerText(), venda);
  console.log("PASS pedido automático, deduplicação e carrinho preservado");

  falha = true;
  await aviso.filter({ hasText: "Conexão indisponível" }).waitFor({ timeout: 9000 });
  assert.equal(await linhas.count(), 1);
  assert.equal(await carrinho.innerText(), venda);
  filas.set(lojas[0], [primeiro, pedido("12", "Pedido durante a queda")]);
  falha = false;
  await linhas.filter({ hasText: "Pedido durante a queda" }).waitFor({ timeout: 9000 });
  await aviso.filter({ hasText: "2 pedidos em acompanhamento" }).waitFor();
  assert.equal(await carrinho.innerText(), venda);
  assert.equal(await page.evaluate(() => window.marcadorSemReload), true);
  if (process.env.PDV_PEDIDOS_CAPTURA) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: process.env.PDV_PEDIDOS_CAPTURA });
  }
  console.log("PASS falha de rede, recuperação por polling, catch-up sem F5 ou perda da venda");

  // A troca entre estabelecimentos só é oferecida pelo PDV após finalizar a venda.
  await page.locator("#abrir-pagamento-pdv").click();
  await page.locator('[data-meio-pdv="Dinheiro"]').click();
  await page.locator("#valor-recebido-frente").fill("20");
  await page.locator("#finish").click();
  await page.locator("#notice").filter({ hasText: "Venda registrada" }).waitFor();
  const trocar = async empresa => {
    await page.locator("#empresa").selectOption(empresa);
    const dialogo = page.locator("#troca-loja-pdv");
    await dialogo.waitFor();
    assert.equal(await linhas.count(), 0);
    await dialogo.locator("[name=senha]").fill("senha-teste");
    await dialogo.getByRole("button", { name: "Confirmar troca" }).click();
  };

  const anterior = ultimoPedidoA;
  travarA = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  for (let tentativa = 0; !atrasada && tentativa < 100; tentativa++) await aguardar(50);
  assert.ok(atrasada);
  filas.set(lojas[1], [pedido("22", "Pedido exclusivo B", { estado: "preparo" })]);
  await trocar(lojas[1]);
  await linhas.filter({ hasText: "Pedido exclusivo B" }).waitFor();
  assert.equal(await linhas.count(), 1);

  filas.set(lojas[0], [pedido("13", "Pedido atual A", { estado: "pronto" })]);
  await trocar(lojas[0]);
  await linhas.filter({ hasText: "Pedido atual A" }).waitFor();
  await atrasada();
  atrasada = undefined;
  assert.ok(ultimoPedidoA > anterior);
  assert.deepEqual(await linhas.allTextContents(), ["Comanda 13 · Pedido atual A · Retirada · Pronto · R$\u00a09,00"]);
  assert.deepEqual(erros, []);
  console.log("PASS A→B→A, limpeza na troca, isolamento e resposta antiga descartada");
} finally {
  if (atrasada) await atrasada();
  await browser.close();
  servidor.close();
}
