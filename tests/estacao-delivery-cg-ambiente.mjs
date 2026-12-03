import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import foto from "../api/foto-cardapio.mjs";
import central from "../central/api/central/estacao-delivery.mjs";
import { id } from "./estacao-delivery-ca-ambiente.mjs";

const root = fileURLToPath(new URL("../", import.meta.url)).replace(/[\\/]$/, "");
const tokens = { dono: id(1), gestor: id(3), servico: null, anon: null };
const tipos = { ".mjs": "text/javascript", ".js": "text/javascript", ".html": "text/html", ".css": "text/css" };
const resposta = (dados, status = 200) => Response.json(dados, { status });

export async function servirCg(db) {
  let fila = Promise.resolve();
  const objetos = new Map();
  const fase = { empresa: id(11), outro: id(12), produto: id(41), mesa: id(43) };
  const real = globalThis.fetch;
  function rpc(nome, dados, token = "gestor") {
    if (!Object.hasOwn(tokens, token) || !/^[a-z_]+$/.test(nome) || Object.keys(dados).some(k => !/^p_[a-z_]+$/.test(k)))
      return Promise.resolve(resposta({}, 403));
    const pares = Object.entries(dados);
    const args = pares.map(([k], i) => k + "=>$" + (i + 1)).join(",");
    const chamada = "public." + nome + "(" + args + ")";
    const papel = token === "anon" ? "anon" : token === "servico" ? "service_role" : "authenticated";
    const valores = pares.map(([, v]) => v !== null && typeof v === "object" ? JSON.stringify(v) : v);
    const op = fila.then(async () => {
      await db.exec("begin; set local role " + papel);
      try {
        await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: tokens[token], aal: "aal2" })]);
        const { rows } = await db.query("select " + chamada + " valor", valores);
        await db.exec("commit");
        return resposta(rows[0]?.valor ?? null);
      } catch (e) {
        await db.exec("rollback");
        return resposta({ code: e.code, message: e.message }, ({ 42501: 403, 23505: 409, P0002: 404 })[e.code] ?? 400);
      }
    });
    fila = op.catch(() => {});
    return op;
  }
  globalThis.fetch = async (input, cfg) => {
    const url = new URL(input);
    if (url.hostname === "127.0.0.1") return real(input, cfg);
    if (url.hostname === "servicodados.ibge.gov.br") {
      if (url.pathname.endsWith("/estados/52")) return resposta({ id: 52, sigla: "GO" });
      if (url.pathname.endsWith("/municipios/5222005")) return resposta({ id: 5222005, nome: "Cidade Fictícia" });
      return resposta({}, 404);
    }
    if (url.hostname !== "ed-teste.invalid") throw new Error("Rede fora da fixture");
    const token = new Headers(cfg?.headers).get("authorization")?.slice(7);
    if (url.pathname.startsWith("/rest/v1/rpc/")) return rpc(url.pathname.split("/").at(-1), JSON.parse(cfg.body ?? "{}"), token);
    if (token !== "servico") return resposta({}, 403);
    const path = url.pathname.replace(/^\/storage\/v1\/object\/(authenticated\/)?ed-rascunhos\//, "");
    if (cfg?.method === "POST") {
      if (objetos.has(path)) return resposta({}, 409);
      objetos.set(path, cfg.body);
      await db.query("insert into storage.objects values('ed-rascunhos',$1)", [path]);
      return resposta({}, 200);
    }
    return objetos.has(path) ? new Response(objetos.get(path)) : resposta({}, 404);
  };
  process.env.SUPABASE_URL = "https://ed-teste.invalid";
  process.env.SUPABASE_ANON_KEY = "anon-do-ensaio";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "servico";

  async function atender(req, res) {
    const url = new URL(req.url, "http://127.0.0.1");
    const enviar = (code, value) => {
      res.statusCode = code;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(value));
    };
    const token = req.headers.authorization?.slice(7) ?? "anon";
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/fixture/")) {
      const partes = [];
      for await (const b of req) partes.push(b);
      const body = partes.length ? JSON.parse(Buffer.concat(partes).toString()) : undefined;
      if (url.pathname.startsWith("/fixture/rest/v1/rpc/")) {
        const nome = url.pathname.split("/").at(-1);
        const r = await rpc(nome, body ?? {}, token);
        return enviar(r.status, await r.json());
      }
      if (url.pathname === "/fixture/rest/v1/membros") return enviar(200, [{ empresas: { id: fase.empresa, nome: "Loja Fictícia A" } }]);
      if (url.pathname.startsWith("/fixture/auth/")) return enviar(200, {
        access_token: "gestor", expires_in: 3600, user: { id: tokens.gestor }
      });
      if (url.pathname === "/api/foto-cardapio" || url.pathname === "/api/central/estacao-delivery") {
        const executar = url.pathname.endsWith("foto-cardapio") ? foto : central;
        return executar({ method: req.method, body, headers: req.headers, query: Object.fromEntries(url.searchParams) }, {
          setHeader: (n, v) => res.setHeader(n, v),
          status: code => ({ json: d => enviar(code, d), end: () => { res.statusCode = code; res.end(); } })
        });
      }
      return enviar(404, {});
    }
    const caminho = resolve(root, "." + url.pathname);
    if (!caminho.startsWith(root + sep) || !Object.hasOwn(tipos, extname(caminho))) return enviar(404, {});
    const arquivo = await readFile(caminho).catch(() => null);
    if (!arquivo) return enviar(404, {});
    res.writeHead(200, { "Content-Type": tipos[extname(caminho)], "Cache-Control": "no-store" });
    res.end(arquivo);
  }
  const server = createServer((q, r) => atender(q, r).catch(e => {
    console.error(e.message);
    if (!r.headersSent) r.writeHead(500);
    r.end();
  }));
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  return { ...fase, objetos, rpc, url: "http://127.0.0.1:" + server.address().port,
    async fechar() { server.closeAllConnections(); await new Promise(ok => server.close(ok)); globalThis.fetch = real; }
  };
}
