export const dias = ["Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira",
  "Sexta-feira", "Sábado", "Domingo"];

export function hora(minutos) {
  if (minutos === null || minutos === undefined) return "";
  const dia = minutos % 1440;
  return [Math.floor(dia / 60), dia % 60].map(n => String(n).padStart(2, "0")).join(":");
}

export function turno(inicio, fim) {
  if (!inicio && !fim) return null;
  if (!inicio || !fim) throw new Error("Preencha início e fim de cada turno.");
  const minutos = valor => valor.split(":").map(Number).reduce((h, m) => h * 60 + m);
  const a = minutos(inicio);
  const b = minutos(fim);
  return { inicio: a, fim: b <= a ? b + 1440 : b };
}

export const dataUtc = data => data ? new Date(data).toISOString().slice(0, 16) : "";
