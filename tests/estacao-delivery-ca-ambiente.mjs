import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import ed from "../central/api/central/estacao-delivery.mjs";
import empresas from "../central/api/central/empresas.mjs";

const raiz = fileURLToPath(new URL("../", import.meta.url));
export const projeto = resolve(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"],
  { cwd: raiz, encoding: "utf8" }).trim(), "..");
export const ferramentas = join(projeto, "_arquivo_morto/painel-ferramentas");
const require = createRequire(import.meta.url);
export const id = numero => "00000000-0000-0000-0000-" + String(numero).padStart(12, "0");
const publico = join(raiz, "central", "public");
const tokens = { dono: id(1), restrito: id(2), gestor: id(3), aal1: id(1) };
const pgLista = new Set(["ed_ca_cidades", "ed_ca_lojas", "ed_ca_envios", "ed_ca_trilha", "ed_ca_metricas"]);

function resposta(dados, status = 200) { return Response.json(dados, { status }); }

export async function iniciarBanco() {
  const { PGlite } = require(process.env.PAINEL_PGLITE_MODULE ??
    join(ferramentas, "firebase-remo/node_modules/@electric-sql/pglite"));
  const db = new PGlite();
  await db.exec(await readFile(join(projeto,
    "_arquivo_morto/painel-evidencia-historico/homologacao-local-stack/auth-fixture.sql"), "utf8"));
  await db.exec("create schema storage; create table storage.buckets(id text primary key,name text,public bool,file_size_limit bigint,allowed_mime_types text[]); create table storage.objects(bucket_id text,name text,primary key(bucket_id,name)); alter table storage.objects enable row level security");
  const pasta = join(raiz, "supabase", "migrations");
  for (const nome of (await readdir(pasta)).filter(n => n.endsWith(".sql")).sort()) {
    try { await db.exec(await readFile(join(pasta, nome), "utf8")); }
    catch (erro) { throw new Error(nome + " | " + erro.message, { cause: erro }); }
    if (/^2026120310450[1-6]/.test(nome)) console.log("Aplicada", nome);
  }
  await db.exec(`
    insert into auth.users(id,email) values ('${id(1)}','ca@example.invalid'),('${id(2)}','restrito@example.invalid'),
      ('${id(3)}','gestor@example.invalid');
    insert into painel_privado.papeis_centrais values ('ed-observador');
    insert into painel_privado.capacidades_por_papel values ('ed-observador','central.sessao');
    insert into painel_privado.vinculos_centrais values ('${id(1)}','central'),('${id(2)}','ed-observador');
    insert into public.empresas(id,nome,cardapio_slug) values
      ('${id(11)}','Loja Fictícia A','loja-ed-a'),('${id(12)}','Loja Fictícia B','loja-ed-b');
    insert into public.membros values ('${id(11)}','${id(3)}','gestor');
  `);
  return db;
}

function simularProvedores(db, pedidos) {
  let fila = Promise.resolve();
  async function rpc(nome, token, dados) {
    if (token !== "servico" && !Object.hasOwn(tokens, token)) return resposta({ code: "PGRST301" }, 401);
    if (!/^(ed_[a-z_]+|central_empresas)$/.test(nome) || Object.keys(dados).some(k => !/^p_[a-z_]+$/.test(k)))
      return resposta({ code: "PGRST202" }, 404);
    const pares = Object.entries(dados);
    const args = pares.map(([key], indice) => key + "=>$" + (indice + 1)).join(",");
    const sql = "public." + nome + "(" + args + ")";
    const consulta = pgLista.has(nome) ? "select coalesce(jsonb_agg(t),'[]') payload from " + sql + " t"
      : "select " + sql + " payload";
    const operacao = fila.then(async () => {
      try {
        await db.exec("begin; set local role " + (token === "servico" ? "service_role" : "authenticated"));
        await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({
          sub: tokens[token] ?? null, aal: token === "aal1" ? "aal1" : "aal2"
        })]);
        const out = await db.query(consulta, pares.map(([, valor]) => valor !== null && typeof valor === "object" ? JSON.stringify(valor) : valor));
        await db.exec("commit");
        return resposta(out.rows[0]?.payload ?? null);
      } catch (erro) {
        await db.exec("rollback");
        return resposta({ code: erro.code, message: erro.message }, erro.code === "42501" ? 403 : 400);
      }
    });
    fila = operacao.catch(() => {});
    return operacao;
  }
  const original = globalThis.fetch;
  globalThis.fetch = async (input, cfg) => {
    const url = new URL(input);
    if (url.hostname === "ed-teste.invalid") {
      const token = cfg.headers.Authorization?.slice(7);
      const nome = url.pathname.split("/").at(-1);
      pedidos.push(nome);
      return rpc(nome, token, JSON.parse(cfg.body ?? "{}"));
    }
    if (url.hostname === "servicodados.ibge.gov.br") {
      pedidos.push(url.pathname);
      if (url.pathname.endsWith("/municipios/5222005")) return resposta({ id: 5222005, nome: "Município fictício A" });
      if (url.pathname.endsWith("/municipios/5220603")) return resposta({ id: 5220603, nome: "Município fictício B" });
      if (url.pathname.endsWith("/estados/52")) return resposta({ id: 52, sigla: "GO" });
      return resposta({}, 404);
    }
    if (url.hostname !== "127.0.0.1") throw new Error("Rede fora do ensaio");
    return original(input, cfg);
  };
  return () => { globalThis.fetch = original; };
}

async function atender(req, res) {
  const url = new URL(req.url, "http://127.0.0.1");
  const rota = url.pathname;
  const tipo = { ".html": "text/html", ".mjs": "text/javascript", ".css": "text/css", ".png": "image/png" };
  const adaptar = (codigo, corpo) => { res.writeHead(codigo, { "Content-Type": "application/json" }); res.end(JSON.stringify(corpo)); };
  if (rota.startsWith("/api/central/")) {
    let bruto = "";
    for await (const chunk of req) bruto += chunk;
    const corpo = bruto ? JSON.parse(bruto) : undefined;
    if (rota.endsWith("/sessao")) return adaptar(200, {
      token: "dono", fatores: [{ id: id(10), nome: "Autenticador do ensaio" }]
    });
    const f = rota.endsWith("/estacao-delivery") ? ed : rota.endsWith("/empresas") ? empresas : null;
    if (!f) return adaptar(404, {});
    return f({ method: req.method, headers: req.headers, body: corpo, query: Object.fromEntries(url.searchParams) }, {
      setHeader: (nome, valor) => res.setHeader(nome, valor),
      status: codigo => ({ json: dados => adaptar(codigo, dados) })
    });
  }
  const nome = ["/", "/estacao-delivery/previa"].includes(rota) ? "/index.html" : rota;
  const arquivo = resolve(publico, "." + nome);
  if (!arquivo.startsWith(publico + sep) || !Object.hasOwn(tipo, extname(arquivo))) return adaptar(404, {});
  try {
    const dados = await readFile(arquivo);
    res.writeHead(200, { "Content-Type": tipo[extname(arquivo)], "Cache-Control": "no-store",
      ...(rota === "/estacao-delivery/previa" && { "X-Robots-Tag": "noindex, nofollow" }) });
    res.end(dados);
  } catch { adaptar(404, {}); }
}

export async function homologacao() {
  const db = await iniciarBanco();
  const pedidos = [];
  const restaurar = simularProvedores(db, pedidos);
  process.env.SUPABASE_URL = "https://ed-teste.invalid";
  process.env.SUPABASE_ANON_KEY = "anon-do-ensaio";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "servico";
  const http = createServer((req, res) => atender(req, res).catch(erro => {
    console.error(erro.message);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }));
  await new Promise((ok, falha) => { http.once("error", falha); http.listen(0, "127.0.0.1", ok); });
  return {
    db, pedidos, url: "http://127.0.0.1:" + http.address().port,
    async fechar() { http.closeAllConnections(); await new Promise(ok => http.close(ok)); restaurar(); await db.close(); }
  };
}
