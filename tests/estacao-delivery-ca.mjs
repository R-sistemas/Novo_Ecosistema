import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { homologacao, id } from "./estacao-delivery-ca-ambiente.mjs";
import { conferirCentral } from "./estacao-delivery-ca-browser.mjs";

test("Estação Delivery na CA com banco descartável", async t => {
  const h = await homologacao();
  t.after(() => h.fechar());
  const { db } = h;
  async function chamar(acao, dados = {}, codigo = 200, token = "dono") {
    const r = await fetch(h.url + "/api/central/estacao-delivery", {
      method: "POST", headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
      body: JSON.stringify({ acao, dados })
    });
    const corpo = await r.json();
    assert.equal(r.status, codigo, acao + " | " + (corpo?.erro ?? "resposta recebida"));
    assert.match(r.headers.get("cache-control"), /no-store/);
    assert.match(r.headers.get("x-robots-tag"), /noindex/);
    return corpo;
  }
  const salvar = (acao, dados, codigo = 200) => chamar(acao, { ...dados, requisicao: randomUUID() }, codigo);
  const publicar = async (estado, revisao) => salvar("publicar", { empresa: id(11), estado, revisao, motivo: "Conferência fictícia" });
  const ficha = (numero, nome) => db.query(`insert into ed_privado.fichas_revisoes
    (empresa_id,revisao,revisao_vinculo,autor_id,nome,segmento)
    select empresa_id,$2,revisao_vinculo,$3,$4,'Padaria' from ed_privado.estabelecimentos where empresa_id=$1`,
    [id(11), numero, id(3), nome]).then(() => db.query("update ed_privado.fichas_revisoes set estado='enviada' where empresa_id=$1 and revisao=$2", [id(11), numero]));

  assert.deepEqual(await chamar("contexto"), { ativa: false, capacidades: [] });
  await chamar("cidades", {}, 403);
  await conferirCentral(h.url, "desligada");
  await db.exec("insert into ed_privado.ca_controle(ed_ca) values(true)");
  assert.equal((await chamar("contexto")).ativa, true);
  assert.equal((await chamar("contexto", {}, 200, "restrito")).ativa, false);
  await chamar("contexto", {}, 403, "aal1");
  await chamar("contexto", {}, 401, null);
  await chamar("ibge", { ibge: 5222005 }, 403, "restrito");
  await chamar("trilha", { pagina: 1 }, 403, "restrito");
  await chamar("metricas", { inicio: "2026-12-01", fim: "2026-12-03" }, 403, "restrito");
  await chamar("lojas", { pagina: 1 }, 403, "gestor");
  assert.equal(h.pedidos.some(x => x.startsWith("/api/v1/localidades")), false);
  console.log("PASS CA desligada preserva navegação, sessão CA, MFA e capacidades negativas");

  const ibge = await chamar("ibge", { ibge: 5222005 });
  assert.deepEqual(ibge, { ibge: 5222005, uf: "GO", nome_ibge: "Município fictício A" });
  await chamar("ibge", { ibge: 5999999 }, 404);
  await salvar("criarCidade", { ibge: 5222005, alias: "www", nome: "Reservada" }, 400);
  const a = await salvar("criarCidade", { ibge: 5222005, alias: "piloto-a", nome: "Cidade Piloto A", uf: "SP" });
  const b = await salvar("criarCidade", { ibge: 5220603, alias: "piloto-b", nome: "Cidade Piloto B" });
  assert.equal(a.uf, "GO");
  let cidades = await chamar("cidades");
  for (const cidade of cidades) {
    assert.equal(cidade.estado, "rascunho");
    await salvar("editarCidade", { cidade: cidade.id, revisao: cidade.revisao, nome: cidade.nome_exibicao, estado: "habilitada" });
  }
  await salvar("editarCidade", { cidade: a.id, revisao: cidades.find(c => c.id === a.id).revisao,
    nome: "Rótulo antigo", estado: "arquivada" }, 409);
  await salvar("vincular", { empresa: id(11), origem: null, cidade: a.id, setor: null, slug: "padaria", revisao: 0 });
  await chamar("loja", { empresa: id(12), cidade: a.id }, 403);
  await chamar("loja", { empresa: id(11), cidade: b.id }, 404);
  let loja = await chamar("loja", { empresa: id(11), cidade: a.id });
  await salvar("vincular", { empresa: id(11), origem: b.id, cidade: a.id, setor: null, slug: "outro", revisao: loja.vinculo }, 409);
  console.log("PASS município verificado no gateway, alias reservado, cadastro, vínculo, CAS e empresa errada");

  await ficha(1, "Padaria da Estação");
  const pendentes = await chamar("envios", { cidade: a.id, pagina: 1 });
  assert.equal(pendentes[0].nome, "Padaria da Estação");
  assert.deepEqual(await chamar("envios", { cidade: b.id, pagina: 1 }), []);
  const ficha1 = { empresa: id(11), ficha: 1 };
  const expirado = await chamar("emitirPrevia", ficha1);
  await db.query("update ed_privado.previews set criado_em=clock_timestamp()-interval '31 minutes' where digest=sha256(decode($1,'hex'))", [expirado]);
  await chamar("previa", { token: expirado }, 404);
  const revogado = await chamar("emitirPrevia", ficha1);
  const valido = await chamar("emitirPrevia", ficha1);
  await chamar("previa", { token: revogado }, 404);
  await chamar("previa", { token: valido }, 404, "restrito");
  const previa = await chamar("previa", { token: valido });
  assert.equal(previa.empresa, id(11));
  assert.equal(previa.nome, "Padaria da Estação");
  await salvar("aprovar", { ...ficha1, publicacao: 9 }, 409);
  await salvar("aprovar", { ...ficha1, publicacao: 0 });
  await chamar("previa", { token: valido }, 404);
  await publicar("despublicada", 1);
  await publicar("publicada", 2);
  await ficha(2, "Edição reprovada");
  const ficha2 = { empresa: id(11), ficha: 2 };
  const token2 = await chamar("emitirPrevia", ficha2);
  await salvar("reprovar", { ...ficha2, publicacao: 3, motivo: "Conteúdo fictício fora das regras" });
  await chamar("previa", { token: token2 }, 404);
  loja = await chamar("loja", { empresa: id(11), cidade: a.id });
  assert.equal(loja.publicacao.ficha, 1);
  assert.equal(loja.publicacao.estado, "publicada");
  console.log("PASS prévia 30 min, expirada/revogada/sem capacidade, aprovação, publicação e reprovação com motivo");

  await salvar("retirada", { empresa: id(11), revisao: 0, habilitar: true, endereco_validado: null }, 400);
  await salvar("retirada", { empresa: id(11), revisao: 0, habilitar: false, endereco_validado: "Rua Fictícia 42" });
  await salvar("retirada", { empresa: id(11), revisao: 1, habilitar: true, endereco_validado: null });
  await salvar("retirada", { empresa: id(11), revisao: 2, habilitar: false, endereco_validado: null });
  await salvar("agenda", { empresa: id(11), revisao: 0, fuso: "America/Sao_Paulo", mensagem: null,
    turnos: [{ dia_iso: 1, ordem: 1, inicio: 540, fim: 720 }] });
  loja = await chamar("loja", { empresa: id(11), cidade: a.id });
  const inicio = new Date(Date.now() - 60_000).toISOString();
  const fim = new Date(Date.now() + 300_000).toISOString();
  await salvar("comando", { empresa: id(11), revisao: loja.agenda.revisao, modo: "FECHADO", inicio, fim, motivo: "Pausa fictícia" });
  const aposComando = await chamar("loja", { empresa: id(11), cidade: a.id });
  assert.equal(aposComando.agenda.comando.modo, "FECHADO");
  await salvar("excecao", { empresa: id(11), revisao: aposComando.agenda.revisao,
    dia: new Date().toISOString().slice(0, 10), tipo: "turnos_especiais", turnos: [{ inicio: 540, fim: 720 }], motivo: "Data fictícia" });
  assert.equal((await chamar("loja", { empresa: id(11), cidade: a.id })).agenda.excecoes[0].turnos[0].inicio, 540);
  console.log("PASS retirada com endereço validado, agenda, intervenção e exceção");

  await db.query("update ed_privado.rollout set ed_publica=true where cidade_id=$1", [a.id]);
  await db.exec(`select public.ed_servico_contar('piloto-a','visita_cidade',null,null);
    select public.ed_servico_contar('piloto-a','clique_co','/padaria','vitrine');
    select public.ed_servico_contar('piloto-a','clique_co','/padaria','vitrine');
    select public.ed_servico_contar('piloto-a','clique_co','/padaria','direto');`);
  const hoje = new Date().toISOString().slice(0, 10);
  const metricas = await chamar("metricas", { inicio: hoje, fim: hoje });
  assert.equal(metricas.find(r => r.origem === "vitrine").contador, 2);
  assert.equal(metricas.find(r => r.origem === "direto").contador, 1);
  await db.query("insert into painel_privado.central_suspensoes values($1,'suspensa',1)", [id(11)]);
  assert.equal((await chamar("loja", { empresa: id(11), cidade: a.id })).licenca, "bloqueada_total");
  assert.equal((await db.query("select count(*)::int n from public.ed_servico_diretorio('piloto-a',10)")).rows[0].n, 0);
  const eventos = await chamar("trilha", { pagina: 1 });
  assert.ok(eventos.some(r => r.acao === "ed.ficha.reprovar" && r.motivo === "Conteúdo fictício fora das regras"));
  assert.ok(eventos.filter(r => r.acao === "ed.retirada.configurar").every(r => r.autor === id(1)
    && r.ocorrido_em && Object.hasOwn(r.antes, "habilitada") && Object.hasOwn(r.depois, "habilitada")));
  assert.ok(eventos.every(r => !r.depois?.impressao));
  console.log("PASS suspensão refletida, métricas por origem e trilha auditável");
  await ficha(3, "Ficha para revisão visual");
  await conferirCentral(h.url, "ativa");

  await salvar("vincular", { empresa: id(11), origem: a.id, cidade: b.id, setor: "bairro", slug: "padaria", revisao: loja.vinculo });
  assert.equal((await db.query("select estado from ed_privado.rotas_legadas where cidade_id=$1 and slug_publico='padaria'", [a.id])).rows[0].estado, "reservada");
  await db.exec("update ed_privado.ca_controle set ed_ca=false");
  await chamar("retirada", { empresa: id(11), revisao: 3, habilitar: true, requisicao: randomUUID() }, 403);
  await chamar("metricas", { inicio: hoje, fim: hoje }, 403);
  assert.equal((await chamar("contexto")).ativa, false);
  console.log("PASS mudança de cidade reserva a rota histórica e rollback oculta e bloqueia a ED");
});
