import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import sharp from "sharp";
import { iniciarBanco } from "./estacao-delivery-ca-ambiente.mjs";
import { servirCg } from "./estacao-delivery-cg-ambiente.mjs";
import { conferirCg } from "./estacao-delivery-cg-browser.mjs";

test("Estação Delivery na Gestão Comercial com banco descartável", async t => {
  const db = await iniciarBanco();
  const h = await servirCg(db);
  t.after(async () => { await h.fechar(); await db.close(); });
  const { empresa, outro, produto, mesa } = h;
  const slug = "loja-ed-a";
  const base = { p_empresa: empresa };
  const publico = { p_slug: slug };
  const itens = [{ produto_id: produto, quantidade: 1 }];
  async function ler(nome, dados, status = 200, token) {
    const r = await h.rpc(nome, dados, token);
    const corpo = await r.json();
    assert.equal(r.status, status, nome + " | " + (corpo?.message ?? ""));
    return corpo;
  }
  const mutar = (nome, dados, status) => ler(nome, { ...base, ...dados, p_requisicao: randomUUID() }, status);
  async function ca(acao, dados, status = 200) {
    const r = await fetch(h.url + "/api/central/estacao-delivery", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer dono" },
      body: JSON.stringify({ acao, dados: { ...dados, requisicao: randomUUID() } })
    });
    const b = await r.json();
    assert.equal(r.status, status, acao + " | " + (b?.erro ?? ""));
    return b;
  }
  async function midia(dados, status = 200) {
    const r = await fetch(h.url + "/api/foto-cardapio?ed_midia=1", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer gestor" },
      body: JSON.stringify({ empresa, ...dados })
    });
    const b = await r.json();
    assert.equal(r.status, status, b.erro);
    assert.match(r.headers.get("cache-control"), /no-store/);
    return b;
  }
  await db.exec(`insert into ed_privado.ca_controle(ed_ca) values(true);
    insert into public.produtos(id,empresa_id,codigo,nome,preco_centavos,ativo,visivel_cardapio)
      values('${produto}','${empresa}','CG01','Produto Fictício',1000,true,true);
    insert into public.mesas_cardapio(token,empresa_id,numero) values('${mesa}','${empresa}',2);`);
  assert.deepEqual(await ler("ed_cg_contexto", base), { ficha: false, agenda: false });
  const legado = (await db.query("select ed_privado.ver_cardapio($1) menu", [slug])).rows[0].menu;
  assert.deepEqual(await ler("ver_cardapio", publico, 200, "anon"), legado);
  const pedido = () => ({ ...publico, p_id: randomUUID(), p_cliente: "Comprador Fictício", p_itens: itens });
  await ler("enviar_pedido", { ...pedido(), p_mesa: null }, 200, "anon");
  await conferirCg(h, "desligada");
  console.log("PASS flags desligadas preservam o JSON do cardápio, pedido legado e interface GC");

  const cidade = await ca("criarCidade", { ibge: 5222005, alias: "teste-cg", nome: "Cidade Fictícia",
    uf: "GO", nome_ibge: "Cidade Fictícia" });
  await ca("editarCidade", { cidade: cidade.id, revisao: cidade.revisao ?? 1, nome: "Cidade Fictícia", estado: "habilitada" });
  await ca("vincular", { empresa, origem: null, cidade: cidade.id, setor: null, slug, revisao: 0 });
  await db.query("update ed_privado.rollout set ed_cg=true, ed_agenda=true where cidade_id=$1", [cidade.id]);
  assert.equal((await ler("ed_cg_contexto", base)).vinculada, true);
  await ler("ed_cg_contexto", { p_empresa: outro }, 403);
  await ler("ed_cg_ficha", { p_empresa: outro }, 403);
  await ler("ed_cg_agenda", { p_empresa: outro }, 403);
  const imagem = await sharp({ create: { width: 40, height: 32, channels: 3, background: "#a8c7af" } })
    .jpeg().withMetadata({ orientation: 1 }).toBuffer();
  await midia({ imagem: Buffer.from("<svg/>").toString("base64") }, 400);
  await midia({ imagem: Buffer.from([255, 216, 255, 1]).toString("base64") }, 400);
  const logo = await midia({ imagem: imagem.toString("base64") });
  assert.equal(h.objetos.size, 1);
  const meta = await sharp(Buffer.from(logo.imagem, "base64")).metadata();
  assert.equal(meta.format, "webp");
  assert.equal(meta.exif, undefined);
  assert.equal((await midia({ chave: logo.chave })).imagem, logo.imagem);
  await midia({ empresa: outro, chave: logo.chave }, 403);
  await ler("ed_servico_registrar_midia", { ...base, p_autor: null, p_chave: logo.chave }, 403);
  console.log("PASS recodificação WebP, EXIF removido, leitura privada e recusa de SVG, arquivo inválido e troca de empresa");

  const ficha = { nome: "Padaria Fictícia", segmento: "padaria", logo: logo.chave, bairro: "Bairro do Ensaio",
    descricao: "Uma ficha de homologação.", telefone: "+556200000000", exibir_telefone: true,
    endereco: { logradouro: "Rua Comercial Privada", numero: "12", bairro: "Centro", cidade: "Cidade", uf: "GO", cep: "00000000" } };
  const rascunho = await mutar("ed_cg_salvar_ficha", { p_base: 0, p_dados: ficha, p_enviar: false });
  assert.equal(rascunho.estado, "rascunho");
  await mutar("ed_cg_salvar_ficha", { p_base: 0, p_dados: ficha, p_enviar: true }, 409);
  const req = { ...base, p_base: 1, p_dados: ficha, p_enviar: true, p_requisicao: randomUUID() };
  assert.deepEqual(await ler("ed_cg_salvar_ficha", req), await ler("ed_cg_salvar_ficha", req));
  const token = await ca("emitirPrevia", { empresa, ficha: 2 });
  assert.equal((await ca("previa", { token })).nome, ficha.nome);
  assert.equal((await ca("midiaPrevia", { token, tipo: "logo" })).imagem, logo.imagem);
  await ca("aprovar", { empresa, ficha: 2, publicacao: 0 });
  await ca("midiaPrevia", { token, tipo: "logo" }, 404);
  assert.equal((await ler("ed_cg_ficha", base)).publicacao, "publicada");
  await mutar("ed_cg_salvar_ficha", { p_base: 2, p_dados: { ...ficha, nome: "Revisão Fictícia" }, p_enviar: true });
  await ca("reprovar", { empresa, ficha: 3, publicacao: 1, motivo: "Foto sem contraste" });
  const reprovada = await ler("ed_cg_ficha", base);
  assert.equal(reprovada.motivo, "Foto sem contraste");
  assert.equal(reprovada.publicada, 2);
  console.log("PASS ficha, rascunho, CAS, envio idempotente, prévia CA, aprovação, nova revisão e reprovação com motivo");

  const avaliar = async instante => (await db.query("select ed_privado.agenda_efetiva($1,$2) estado", [empresa, instante])).rows[0].estado;
  assert.equal(await avaliar("2026-12-01T02:00:00Z"), "indisponivel");
  const bloqueio = await ler("enviar_pedido", { ...pedido(), p_mesa: mesa }, 400, "anon");
  assert.equal(bloqueio.message, "indisponivel");
  const turnos = [{ dia_iso: 1, ordem: 1, inicio: 540, fim: 720 }, { dia_iso: 1, ordem: 2, inicio: 1320, fim: 1560 }];
  const agenda = { p_revisao: 0, p_fuso: "America/Sao_Paulo", p_mensagem: "Fechada neste horário", p_turnos: turnos, p_central: false };
  await mutar("ed_salvar_agenda", agenda);
  await mutar("ed_salvar_agenda", agenda, 409);
  assert.equal(await avaliar("2026-11-30T14:00:00Z"), "aberta");
  assert.equal(await avaliar("2026-12-01T04:05:00Z"), "aberta");
  const revisaoAgenda = async () => (await ler("ed_cg_agenda", base)).revisao;
  const feriado = { p_revisao: await revisaoAgenda(), p_dia: "2026-12-01", p_tipo: "fechada", p_turnos: [], p_motivo: "Feriado fictício" };
  await mutar("ed_cg_excecao", feriado);
  assert.notEqual(await avaliar("2026-12-01T04:05:00Z"), "aberta");
  const fim = new Date(Date.now() + 3_600_000).toISOString();
  await mutar("ed_cg_comando", { p_revisao: await revisaoAgenda(), p_modo: "FECHADO", p_inicio: null, p_fim: fim, p_motivo: "Fechamento imediato" });
  assert.equal((await ler("ed_cg_agenda", base)).efetivo, "pausa");
  await mutar("ed_cg_comando", { p_revisao: await revisaoAgenda(), p_modo: "ABERTO", p_inicio: null, p_fim: fim, p_motivo: "Teste de pedido" });
  assert.equal((await ler("ed_cg_agenda", base)).efetivo, "aberta");
  console.log("PASS agenda em dois turnos, virada de dia, feriado, CAS e fechamento imediato");

  assert.equal(await ler("ed_checkout_retirada", publico, 200, "anon"), null);
  await ler("ed_enviar_retirada", pedido(), 403, "anon");
  await ler("enviar_pedido", { ...pedido(), p_mesa: null }, 400, "anon");
  await ler("enviar_pedido", { ...pedido(), p_mesa: mesa }, 200, "anon");
  await ca("retirada", { empresa, revisao: 0, habilitar: true, endereco_validado: null }, 400);
  await ca("retirada", { empresa, revisao: 0, habilitar: true, endereco_validado: "Rua de Retirada Fictícia 90" });
  const menu = await ler("ver_cardapio", publico, 200, "anon");
  assert.equal(menu.ed_checkout.retirada, true);
  assert.doesNotMatch(JSON.stringify(menu), /Rua de Retirada|Rua Comercial/);
  assert.equal(await ler("ed_checkout_retirada", publico, 200, "anon"), "Rua de Retirada Fictícia 90");
  const retirada = pedido();
  await ler("ed_enviar_retirada", retirada, 200, "anon");
  await ler("ed_enviar_retirada", retirada, 200, "anon");
  const consulta = { ...publico, p_pedido: retirada.p_id };
  assert.equal(await ler("ed_checkout_retirada", consulta, 200, "anon"), "Rua de Retirada Fictícia 90");
  await conferirCg(h, "ativa");
  await ca("retirada", { empresa, revisao: 1, habilitar: false, endereco_validado: null });
  assert.equal(await ler("ed_checkout_retirada", publico, 200, "anon"), null);
  assert.equal(await ler("ed_checkout_retirada", consulta, 200, "anon"), "Rua de Retirada Fictícia 90");
  console.log("PASS QR mesa, retirada off/on com endereço validado, isolamento do endereço e replay");
});
