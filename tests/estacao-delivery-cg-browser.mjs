import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { projeto, ferramentas } from "./estacao-delivery-ca-ambiente.mjs";

const require = createRequire(import.meta.url);
const saida = process.env.ED_TEST_EVIDENCIA ?? join(projeto, "_arquivo_morto/painel-evidencia-historico/vitrine-estacao-delivery/FASE3-CG");
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";

async function pagina(browser, h, width) {
  const page = await browser.newPage({ viewport: { width, height: 890 }, serviceWorkers: "block" });
  await page.route("**/*", async rota => {
    const url = new URL(rota.request().url());
    if (url.hostname.endsWith(".supabase.co")) {
      const req = rota.request();
      const headers = {};
      for (const header of ["authorization", "content-type"]) {
        const valor = req.headers()[header];
        if (valor) headers[header] = valor;
      }
      const r = await fetch(h.url + "/fixture" + url.pathname + url.search, {
        method: req.method(), headers, body: req.postData() ?? undefined
      });
      const corpo = await r.text();
      if (page.isClosed()) return;
      return rota.fulfill({ status: r.status, contentType: "application/json", body: corpo }).catch(erro => {
        if (!page.isClosed()) throw erro;
      });
    }
    if (url.origin !== h.url) return rota.abort();
    if (url.pathname === "/api/painel-preferencias") return rota.fulfill({ json: {
      slug: "loja-ed-a", nome: "Loja Fictícia A", cardapio_cor: "#175d2d", cardapio_fundo: "#f4f6f2"
    } });
    if (url.pathname === "/api/painel-catalogo") return rota.fulfill({ json: { produtos: [] } });
    if (url.pathname.startsWith("/api/") && url.pathname !== "/api/foto-cardapio")
      return rota.fulfill({ json: {} });
    return rota.continue();
  });
  return page;
}

async function abrir(browser, h, width) {
  const page = await pagina(browser, h, width);
  await page.goto(h.url + "/admin-loja.html?empresa_id=" + h.empresa);
  await page.locator("#login [name=email]").fill("gestor@example.invalid");
  await page.locator("#login [name=senha]").fill("senha-ficticia");
  await page.locator("#login button").click();
  if (width <= 850) await page.locator("#menu-painel").click();
  await page.locator("#aba-preferencias").click({ timeout: 8000 });
  return page;
}

async function conferirRetirada(browser, h) {
  const page = await pagina(browser, h, 360);
  const consultas = [];
  page.on("request", r => {
    if (r.url().includes("/rpc/ed_checkout_retirada")) consultas.push("endereco");
  });
  await page.goto(h.url + "/cardapio.html?loja=loja-ed-a");
  await page.locator('[aria-label^="Adicionar "]').first().click();
  assert.equal(consultas.length, 0);
  await page.locator("#ver-pedido").click();
  await page.getByRole("button", { name: "Retirar no local", exact: true }).click();
  const texto = "Endereço de retirada · Rua de Retirada Fictícia 90";
  await page.getByText(texto, { exact: true }).waitFor();
  assert.ok(await page.locator("#total").isVisible());
  await page.locator('.ed-checkout-retirada input[name="cliente"]').fill("Comprador do ensaio");
  await page.getByRole("button", { name: "Confirmar retirada" }).click();
  await page.locator("#endereco-retirada-confirmado").waitFor();
  assert.ok(new URL(page.url()).searchParams.get("pedido"));
  await page.reload();
  await page.locator("#endereco-retirada-confirmado").waitFor();
  assert.ok(consultas.length >= 3);
  await page.screenshot({ path: join(saida, "RETIRADA-360.png"), fullPage: true });
  await page.waitForLoadState("networkidle");
  await page.close();
}

export async function conferirCg(h, estado) {
  if (process.env.ED_SO_SQL === "1") return;
  const { chromium } = require(process.env.PAINEL_PLAYWRIGHT_MODULE ?? join(ferramentas, "catalogo-browser/node_modules/playwright-core"));
  const browser = await chromium.launch({ executablePath: existsSync(chrome) ? chrome : undefined, headless: true });
  try {
    if (estado === "desligada") {
      const page = await abrir(browser, h, 1280);
      assert.equal(await page.locator("#area-preferencias").isVisible(), true);
      assert.equal(await page.locator("#ed-cg").count(), 0);
      await page.waitForLoadState("networkidle");
      return;
    }
    await mkdir(saida, { recursive: true });
    for (const largura of [360, 1280]) {
      const page = await abrir(browser, h, largura);
      await page.getByText("Motivo da reprovação · Foto sem contraste", { exact: true }).waitFor();
      const ed = page.locator("#ed-cg");
      assert.ok(await ed.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await ed.screenshot({ path: join(saida, "CG-" + largura + ".png") });
      if (largura === 1280) {
        const png = await sharp({ create: { width: 36, height: 28, channels: 3, background: "#5c7b68" } }).png().toBuffer();
        await ed.locator('input[name=foto]').setInputFiles({ name: "exemplo.png", mimeType: "image/png", buffer: png });
        await ed.getByText("Imagem validada. Salve a ficha para vinculá-la à revisão.").waitFor();
        await ed.getByRole("button", { name: "Salvar rascunho" }).click();
        await ed.getByText("Rascunho salvo.", { exact: true }).waitFor();
      }
      await page.waitForLoadState("networkidle");
      await page.close();
    }
    await conferirRetirada(browser, h);
    console.log("PASS Chrome 360 e 1280 na própria Gestão Comercial, formulário, agenda e upload pela interface");
  } finally {
    await browser.close();
  }
}
