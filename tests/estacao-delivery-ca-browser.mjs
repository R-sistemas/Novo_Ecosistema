import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { projeto, ferramentas } from "./estacao-delivery-ca-ambiente.mjs";

const require = createRequire(import.meta.url);
const pasta = join(projeto, "_arquivo_morto/painel-evidencia-historico/vitrine-estacao-delivery/FASE2-CA");
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";

async function entrar(page, url) {
  await page.goto(url);
  await page.locator("#login input[name=email]").fill("ca@example.invalid");
  await page.locator("#login input[name=senha]").fill("senha-ficticia");
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await page.getByLabel("Código de 6 dígitos").fill("123456");
  const contexto = page.waitForResponse(r => r.url().endsWith("/api/central/estacao-delivery") &&
    r.request().postDataJSON()?.acao === "contexto");
  await page.getByRole("button", { name: "Verificar código" }).click();
  await contexto;
}

export async function conferirCentral(url, modo) {
  if (process.env.ED_SO_SQL === "1") return;
  const base = process.env.PAINEL_PLAYWRIGHT_MODULE ?? join(ferramentas, "catalogo-browser/node_modules/playwright-core");
  const { chromium } = require(base);
  const browser = await chromium.launch({ executablePath: existsSync(chrome) ? chrome : undefined, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const erros = [];
    page.on("pageerror", erro => erros.push(erro.message));
    await entrar(page, url);
    const entrada = page.locator("#nav-estacao-delivery");
    if (modo === "desligada") {
      assert.equal(await entrada.isVisible(), false);
      assert.equal(await page.getByRole("heading", { name: "Inventário", exact: true }).isVisible(), true);
      return;
    }
    await entrada.click();
    await page.getByRole("heading", { name: "Cidades" }).waitFor();
    assert.equal(await page.getByText("Cidade Piloto A · Habilitada", { exact: true }).isVisible(), true);
    await page.getByRole("button", { name: "Fichas", exact: true }).click();
    await page.getByRole("button", { name: "Abrir prévia" }).click();
    await page.getByRole("heading", { name: "Prévia da ficha" }).waitFor();
    assert.equal(await page.getByRole("heading", { name: "Ficha para revisão visual" }).isVisible(), true);
    assert.match(new URL(page.url()).pathname, /\/estacao-delivery\/previa$/);
    const nova = await browser.newPage({ viewport: { width: 360, height: 800 } });
    await entrar(nova, page.url());
    await nova.getByRole("heading", { name: "Prévia da ficha" }).waitFor();
    await mkdir(pasta, { recursive: true });
    assert.ok(await nova.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await nova.screenshot({ path: join(pasta, "PREVIA-360.png"), fullPage: true });
    await nova.close();
    await page.getByRole("button", { name: "Aprovar e publicar" }).click();
    await page.getByText("Ficha aprovada para publicação.", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Lojas", exact: true }).click();
    await page.getByRole("button", { name: "Abrir Loja Fictícia A" }).click();
    await page.getByText("Suspensa no licenciamento", { exact: true }).waitFor();
    await page.getByText("Publicação", { exact: true }).click();
    assert.equal(await page.getByText("Publicada na ED.", { exact: true }).isVisible(), true);
    await page.getByRole("button", { name: "Métricas", exact: true }).click();
    await page.getByText("Link direto", { exact: true }).waitFor();
    await page.screenshot({ path: join(pasta, "METRICAS-1280.png"), fullPage: true });
    assert.deepEqual(erros, []);
    console.log("PASS Chrome 360/1280, prévia com novo login, aprovação, suspensão e métricas na Central");
  } finally {
    await browser.close();
  }
}
