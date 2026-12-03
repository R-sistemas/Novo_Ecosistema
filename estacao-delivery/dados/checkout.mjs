import { executar } from "../../supabase-pdv.mjs";

export const enderecoRetirada = (slug, pedido = null) => executar("ed_checkout_retirada", { p_slug: slug, p_pedido: pedido });
export const enviarRetirada = (slug, id, cliente, itens) => executar("ed_enviar_retirada", {
  p_slug: slug, p_id: id, p_cliente: cliente, p_itens: itens
});
