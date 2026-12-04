const tamanhoMaximo = 400 * 1024;
const objetoEsperado = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/[a-f0-9]{32}\.webp$/;

function origemBanco(valor) {
  const url = new URL(valor);
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash)
    throw new Error("Origem ED inválida");
  return url.origin;
}

export function conectarEdPublica(ambiente) {
  const origem = origemBanco(ambiente.ED_PUBLICA_SUPABASE_URL);
  const chave = ambiente.ED_PUBLICA_SUPABASE_SERVICE_ROLE_KEY;
  if (!chave || chave === ambiente.SUPABASE_SERVICE_ROLE_KEY || chave === ambiente.SUPABASE_ANON_KEY)
    throw new Error("Acesso ED indisponível");
  const headers = { apikey: chave, Authorization: "Bearer " + chave };
  const requisitar = (rota, opcoes) => fetch(new URL(rota, origem), {
    ...opcoes, redirect: "error", signal: AbortSignal.timeout(5000)
  });

  async function rpc(nome, corpo) {
    const r = await requisitar("/rest/v1/rpc/" + nome, {
      method: "POST", body: JSON.stringify(corpo),
      headers: { ...headers, "Content-Type": "application/json" }
    });
    if (r.ok) return r.json();
    const erro = r.status === 400 ? await r.json().catch(() => null) : null;
    throw Object.assign(new Error("Consulta ED indisponível"), { cursorInvalido: erro?.code === "22023" });
  }

  return {
    contar: (alias, evento, caminho, origem) => rpc("ed_servico_contar", {
      p_alias: alias, p_evento: evento, p_caminho: caminho, p_origem: origem
    }),
    reservar: (pedido, slug, alias, caminho, vitrine) => rpc("ed_servico_reservar_origem", {
      p_pedido: pedido, p_slug: slug, p_alias: alias, p_caminho: caminho, p_vitrine: vitrine
    }),
    indexacao: (alias, caminho) => rpc("ed_servico_indexacao", { p_alias: alias, p_caminho: caminho }),
    pwa: () => rpc("ed_servico_pwa_raiz", {}),
    cidades: () => rpc("ed_servico_cidades_publicas", {}),
    diretorio: (alias, busca, cursor) => rpc("ed_servico_diretorio_pagina", {
      p_alias: alias, p_busca: busca, p_cursor: cursor
    }),
    limitar: (chave, classe) => rpc("ed_servico_limitar_publico", { p_chave: chave, p_classe: classe }),
    cardapio: (rota, operacao) => rpc("ed_servico_co_canonico", {
      p_alias: rota.alias, p_caminho: rota.caminho, p_pedido: operacao.pedido, p_mesa: operacao.mesa
    }),
    async midia(alias, caminho, chave) {
      const objeto = await rpc("ed_servico_midia_publica", { p_alias: alias, p_caminho: caminho, p_chave: chave });
      if (objeto === null) return null;
      if (typeof objeto !== "string" || !objetoEsperado.test(objeto) || !objeto.endsWith("/" + chave + ".webp"))
        throw new Error("Objeto ED inválido");
      const r = await requisitar("/storage/v1/object/authenticated/ed-rascunhos/" + objeto, { headers });
      if (r.status === 404) return null;
      if (!r.ok || !r.body || Number(r.headers.get("content-length")) > tamanhoMaximo)
        throw new Error("Imagem ED indisponível");
      const partes = [];
      let tamanho = 0;
      for await (const parte of r.body) {
        tamanho += parte.length;
        if (tamanho > tamanhoMaximo) throw new Error("Imagem ED acima do limite");
        partes.push(parte);
      }
      const bytes = Buffer.concat(partes);
      if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP")
        throw new Error("Imagem ED inválida");
      return bytes;
    }
  };
}
