import { z } from "zod";
import { agregarDiasHabiles } from "./cobros";

export type Frecuencia = "diario" | "semanal" | "quincenal";

/** Días entre cuotas según frecuencia */
export const DIAS_FRECUENCIA: Record<Frecuencia, number> = {
  diario: 1,
  semanal: 7,
  quincenal: 15,
};

/** Etiquetas en español */
export const LABEL_FRECUENCIA: Record<Frecuencia, string> = {
  diario: "Diario",
  semanal: "Semanal",
  quincenal: "Quincenal",
};

export const creditoSchema = z
  .object({
    monto_prestado: z.coerce.number().positive("Debe ser mayor a 0").max(1_000_000),
    interes_porcentaje: z.coerce.number().min(0, "No puede ser negativo").max(100),
    seguro_valor: z.coerce.number().min(0).max(100_000).optional().default(0),
    frecuencia_pago: z.enum(["diario", "semanal", "quincenal"]),
    numero_cuotas: z.coerce.number().int().min(1, "Mínimo 1 cuota").max(365),
    fecha_inicio: z.string().min(1, "Requerida"),
  });

export type CreditoForm = z.input<typeof creditoSchema>;
export type CreditoData = z.output<typeof creditoSchema>;

export interface CalculoCredito {
  monto_prestado: number;
  interes_valor: number;
  seguro_valor: number;
  total_a_cobrar: number;
  valor_cuota: number;
  numero_cuotas: number;
  frecuencia_pago: Frecuencia;
  plazo_dias: number;
  fecha_inicio: string; // ISO date YYYY-MM-DD
  fecha_fin_estimada: string;
}

/** Redondea a 2 decimales */
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Motor financiero: calcula totales y cuota a partir del préstamo + interés + seguro */
export function calcularCredito(input: CreditoData): CalculoCredito {
  const monto = Number(input.monto_prestado);
  const interesPct = Number(input.interes_porcentaje);
  const seguro = Number(input.seguro_valor ?? 0);
  const cuotas = Number(input.numero_cuotas);
  const frec = input.frecuencia_pago as Frecuencia;

  const interes_valor = r2(monto * (interesPct / 100));
  const total = r2(monto + interes_valor + seguro);
  const cuota = r2(total / cuotas);
  const plazo_dias = cuotas * DIAS_FRECUENCIA[frec];

  // Calcular fecha fin (fecha_inicio is the first payment, so last payment is in (cuotas - 1) periods)
  let fechaFinStr = "";
  if (frec === "diario") {
    fechaFinStr = agregarDiasHabiles(input.fecha_inicio, cuotas - 1);
  } else {
    const inicio = new Date(input.fecha_inicio + "T00:00:00");
    const fin = new Date(inicio);
    fin.setDate(fin.getDate() + (cuotas - 1) * DIAS_FRECUENCIA[frec]);
    fechaFinStr = fin.toISOString().slice(0, 10);
  }

  return {
    monto_prestado: r2(monto),
    interes_valor,
    seguro_valor: r2(seguro),
    total_a_cobrar: total,
    valor_cuota: cuota,
    numero_cuotas: cuotas,
    frecuencia_pago: frec,
    plazo_dias,
    fecha_inicio: input.fecha_inicio,
    fecha_fin_estimada: fechaFinStr,
  };
}

/** Genera un número de crédito legible: CR-AAMMDD-XXXX */
export function generarNumeroCredito(): string {
  const d = new Date();
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const rnd = Math.floor(1000 + Math.random() * 9000);
  return `CR-${yy}${mm}${dd}-${rnd}`;
}

/** Hoy en formato YYYY-MM-DD según hora local */
export function hoyISO(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}
