export const dias = ["Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira",
  "Sexta-feira", "Sábado", "Domingo"];

export function formatarHora(minutos) {
  if (minutos == null) return "";
  const dia = minutos % 1440;
  return [Math.floor(dia / 60), dia % 60].map(v => String(v).padStart(2, "0")).join(":");
}

export function turnosDosCampos(valores, prefixo) {
  return [1, 2].flatMap(ordem => {
    const a = valores[prefixo + "inicio" + ordem];
    const b = valores[prefixo + "fim" + ordem];
    if (!a && !b) return [];
    if (!a || !b) throw new Error("Preencha início e fim de cada turno.");
    const minutos = hora => hora.split(":").map(Number).reduce((h, m) => h * 60 + m);
    const inicio = minutos(a);
    const fim = minutos(b);
    return [{ ordem, inicio, fim: fim <= inicio ? fim + 1440 : fim }];
  });
}

export const dataUtc = valor => valor ? new Date(valor).toISOString().slice(0, 16) : "";
