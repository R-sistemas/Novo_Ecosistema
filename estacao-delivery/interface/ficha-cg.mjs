import { lerFicha, lerMidia, enviarMidia, salvarFicha } from "../dados/cg.mjs";
import { enderecoCampos, statusFicha, dadosFicha } from "../regras/ficha-cg.mjs";
import { criar, campo, botao, secao, acaoForm } from "./componentes-cg.mjs";

function midia(empresa, tipo, rotulo, chave, mudou) {
  const bloco = criar("div", null, { class: "ed-cg-midias" });
  const label = campo(rotulo, tipo, { tipo: "file", accept: "image/jpeg,image/png,image/webp" });
  const img = criar("img", null, { alt: rotulo + " da revisão" });
  const status = criar("p", "", { role: "status" });
  const limpar = botao("Remover " + rotulo.toLowerCase(), "button");
  const input = label.querySelector("input");
  img.hidden = limpar.hidden = true;
  function exibir(dados) {
    img.hidden = false;
    img.src = "data:image/webp;base64," + dados.imagem;
    limpar.hidden = false;
  }
  if (chave) void lerMidia(empresa, chave).then(exibir).catch(() => {
    status.textContent = "A imagem guardada não pôde ser aberta.";
    limpar.hidden = false;
  });
  limpar.onclick = () => { img.removeAttribute("src"); img.hidden = limpar.hidden = true; mudou(null); };
  input.onchange = async () => {
    const arquivo = input.files[0];
    if (!arquivo) return;
    input.disabled = limpar.disabled = true;
    const envios = [...bloco.closest("form").querySelectorAll('button[type="submit"]')];
    envios.forEach(b => { b.disabled = true; });
    status.textContent = "Validando imagem…";
    try {
      const dados = await enviarMidia(empresa, arquivo);
      exibir(dados);
      mudou(dados.chave);
      status.textContent = "Imagem validada. Salve a ficha para vinculá-la à revisão.";
    } catch (erro) {
      status.textContent = erro.message;
    } finally {
      input.value = "";
      input.disabled = limpar.disabled = false;
      if (![...bloco.closest("form").querySelectorAll('input[type="file"]')].some(i => i.disabled))
        envios.forEach(b => { b.disabled = false; });
    }
  };
  bloco.append(label, img, limpar, status);
  return bloco;
}

export async function montarFichaCg(empresa, contexto, recarregar) {
  const ficha = await lerFicha(empresa);
  const d = ficha.dados;
  const status = statusFicha(ficha, contexto.suspensa);
  const painel = secao("Ficha da loja", true);
  painel.append(criar("p", "Revisão de trabalho · " + status.pendente), criar("p", status.publicado));
  if (status.suspensa) painel.append(criar("p", "Suspensa no licenciamento."));
  if (ficha.motivo) painel.append(criar("p", "Motivo da reprovação · " + ficha.motivo));
  if (!contexto.vinculada) {
    painel.append(criar("p", "A Central precisa vincular a loja a uma cidade para receber a ficha."));
    return painel;
  }
  const form = criar("form", null, { class: "ed-cg-form" });
  const aviso = criar("p", "", { role: "status" });
  const midias = { logo: d.logo ?? null, foto: d.foto ?? null };
  const adicionar = (nome, rotulo) => midia(empresa, nome, rotulo, midias[nome], chave => {
    midias[nome] = chave;
    form.dataset.midias = JSON.stringify(midias);
  });
  const endereco = secao("Endereço comercial privado");
  endereco.append(criar("p", "O endereço comercial fica na Gestão Comercial."));
  for (const [rotulo, nome] of enderecoCampos) endereco.append(campo(rotulo, "end_" + nome, { valor: d.endereco?.[nome], maxlength: 120 }));
  const desc = campo("Descrição", "descricao", { tipo: "textarea", valor: d.descricao, maxlength: 600 });
  const contador = criar("small", "", { "aria-live": "polite" });
  desc.append(contador);
  const descInput = desc.querySelector("textarea");
  const contar = () => { contador.textContent = descInput.value.length + " / 600"; };
  descInput.addEventListener("input", contar);
  contar();
  const envio = botao("Enviar para aprovação");
  envio.value = "enviar";
  form.append(campo("Nome público", "nome", { valor: d.nome, maxlength: 100, required: "" }),
    campo("Segmento", "segmento", { valor: d.segmento ?? "", required: "",
      opcoes: [["","Selecione"], ...ficha.segmentos.map(s => [s.codigo, s.rotulo])] }),
    campo("Bairro ou setor", "bairro", { valor: d.bairro, maxlength: 100 }), desc, endereco,
    campo("Telefone comercial", "telefone", { tipo: "tel", valor: d.telefone, maxlength: 16 }),
    campo("Solicitar exibição pública do telefone", "exibir_telefone", { tipo: "checkbox", valor: d.exibir_telefone }),
    campo("WhatsApp comercial para pós-pedido", "whatsapp", { tipo: "tel", valor: d.whatsapp, maxlength: 16 }),
    campo("Autorizar revisão do WhatsApp para suporte pós-pedido", "autoriza_whatsapp", { tipo: "checkbox", valor: Boolean(d.whatsapp) }),
    adicionar("logo", "Logotipo"), adicionar("foto", "Foto da loja"), aviso, botao("Salvar rascunho"), envio);
  form.dataset.midias = JSON.stringify(midias);
  acaoForm(form, aviso, async (valores, acao, requisicao) => {
    const enviar = acao === "enviar";
    await salvarFicha(empresa, ficha.revisao, dadosFicha(valores, midias), enviar, requisicao);
    recarregar(enviar ? "Ficha enviada para aprovação." : "Rascunho salvo.");
  });
  painel.append(form);
  return painel;
}
