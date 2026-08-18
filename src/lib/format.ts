export type Moneda = "PEN" | "COP" | "USD" | "EUR";

const SIMBOLOS: Record<Moneda, string> = {
  PEN: "S/",
  COP: "$",
  USD: "US$",
  EUR: "€",
};

export function simboloMoneda(m: Moneda | string | null | undefined): string {
  return SIMBOLOS[(m as Moneda) ?? "PEN"] ?? "S/";
}

export function fmtMoneda(valor: number | string | null | undefined, moneda: Moneda | string = "PEN"): string {
  const n = Number(valor ?? 0);
  const s = simboloMoneda(moneda);
  return `${s} ${n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fmtFecha(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const date = typeof d === "string" ? (d.includes("T") ? new Date(d) : new Date(d + "T00:00:00")) : d;
  if (isNaN(date.getTime())) return "—";
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function fmtFechaHora(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  if (isNaN(date.getTime())) return "—";
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${fmtFecha(date)} ${hh}:${min}`;
}
