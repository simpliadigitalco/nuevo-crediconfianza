import { z } from "zod";
import { DIAS_FRECUENCIA, type Frecuencia } from "./creditos";

export type MetodoPago = "efectivo" | "yape" | "bcp" | "plin";

export const LABEL_METODO: Record<MetodoPago, string> = {
  efectivo: "Efectivo",
  yape: "Yape",
  bcp: "BCP",
  plin: "Plin",
};

export const pagoSchema = z.object({
  monto_abono: z.coerce.number().positive("Debe ser mayor a 0"),
  metodo_pago: z.enum(["efectivo", "yape", "bcp", "plin"]).default("efectivo"),
  fecha_pago: z.string().min(1, "Requerida"),
});

export type PagoForm = z.input<typeof pagoSchema>;

/** Diferencia en días enteros entre dos fechas YYYY-MM-DD (b - a) */
export function diffDias(a: string, b: string): number {
  const da = new Date(a + "T00:00:00").getTime();
  const db = new Date(b + "T00:00:00").getTime();
  return Math.floor((db - da) / 86400000);
}

/** Cuenta días hábiles (lunes a sábado) entre dos fechas YYYY-MM-DD (inclusive ambos) */
export function contarDiasHabiles(desde: string, hasta: string): number {
  const dDesde = new Date(desde + "T00:00:00");
  const dHasta = new Date(hasta + "T00:00:00");
  if (dHasta < dDesde) return 0;
  let count = 0;
  const temp = new Date(dDesde);
  while (temp <= dHasta) {
    if (temp.getDay() !== 0) { // 0 = Domingo
      count++;
    }
    temp.setDate(temp.getDate() + 1);
  }
  return count;
}

/** Suma N días hábiles (lunes a sábado) a una fecha YYYY-MM-DD, saltando domingos */
export function agregarDiasHabiles(fecha: string, n: number): string {
  const d = new Date(fecha + "T00:00:00");
  let count = 0;
  while (count < n) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0) { // No es Domingo
      count++;
    }
  }
  return d.toISOString().slice(0, 10);
}

export interface EstadoMora {
  cuotasEsperadas: number;
  cuotasAtrasadas: number;
  diasAtraso: number;
  montoVencido: number;
}

/**
 * Calcula el estado de mora de un crédito dado:
 * - cuotasEsperadas: cuántas cuotas deberían estar pagadas a la fecha
 * - diasAtraso: días desde la fecha de la cuota más antigua sin pagar
 */
export function calcularMora(args: {
  fecha_inicio: string;
  frecuencia_pago: Frecuencia;
  numero_cuotas: number;
  cuotas_pagadas: number;
  valor_cuota: number;
  hoy?: string;
}): EstadoMora {
  const hoy = args.hoy ?? hoyISO();
  const esDiario = args.frecuencia_pago === "diario";

  let cuotasEsperadas = 0;
  if (esDiario) {
    const habiles = contarDiasHabiles(args.fecha_inicio, hoy);
    const transcurridos = habiles - 1;
    cuotasEsperadas = transcurridos >= 0
      ? Math.min(transcurridos + 1, args.numero_cuotas)
      : 0;
  } else {
    const dF = DIAS_FRECUENCIA[args.frecuencia_pago];
    const transcurridos = diffDias(args.fecha_inicio, hoy);
    cuotasEsperadas = transcurridos >= 0
      ? Math.min(Math.floor(transcurridos / dF) + 1, args.numero_cuotas)
      : 0;
  }

  const cuotasAtrasadas = Math.max(0, cuotasEsperadas - args.cuotas_pagadas);

  let diasAtraso = 0;
  if (cuotasAtrasadas > 0) {
    if (esDiario) {
      const fechaISO = agregarDiasHabiles(args.fecha_inicio, args.cuotas_pagadas);
      const habilesAtraso = contarDiasHabiles(fechaISO, hoy);
      diasAtraso = Math.max(0, habilesAtraso - 1);
    } else {
      const dF = DIAS_FRECUENCIA[args.frecuencia_pago];
      const fechaCuotaPendiente = new Date(args.fecha_inicio + "T00:00:00");
      fechaCuotaPendiente.setDate(
        fechaCuotaPendiente.getDate() + args.cuotas_pagadas * dF,
      );
      const fechaISO = fechaCuotaPendiente.toISOString().slice(0, 10);
      diasAtraso = Math.max(0, diffDias(fechaISO, hoy));
    }
  }

  return {
    cuotasEsperadas,
    cuotasAtrasadas,
    diasAtraso,
    montoVencido: cuotasAtrasadas * args.valor_cuota,
  };
}

export function hoyISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function horaActualHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:00`;
}

export function obtenerAtrasoDetalle(r: {
  fecha_inicio: string;
  frecuencia_pago: string;
  numero_cuotas: number;
  cuotas_pagadas: number;
  valor_cuota: number;
  saldo_pendiente: number;
}, today: string) {
  const DIAS_FREQ: Record<string, number> = { diario: 1, semanal: 7, quincenal: 15, mensual: 30 };
  const esDiario = r.frecuencia_pago === "diario";
  const todayMs = new Date(today + "T00:00:00").getTime();
  
  let cuotasEsperadas = 0;
  if (esDiario) {
    const habiles = contarDiasHabiles(r.fecha_inicio, today);
    const trans = habiles - 1;
    cuotasEsperadas = trans >= 0
      ? Math.min(trans + 1, Number(r.numero_cuotas))
      : 0;
  } else {
    const dF = DIAS_FREQ[r.frecuencia_pago] ?? 1;
    const inicioMs = new Date(r.fecha_inicio + "T00:00:00").getTime();
    const diff = todayMs - inicioMs;
    cuotasEsperadas = diff >= 0
      ? Math.min(Math.floor(Math.floor(diff / 86400000) / dF) + 1, Number(r.numero_cuotas))
      : 0;
  }
  const cuotasAtrasadas = Math.max(0, cuotasEsperadas - Number(r.cuotas_pagadas ?? 0));

  let hoyEsDiaPago = false;
  if (esDiario) {
    const todayIsSunday = new Date(today + "T00:00:00").getDay() === 0;
    hoyEsDiaPago = !todayIsSunday && cuotasEsperadas > 0 && cuotasEsperadas <= Number(r.numero_cuotas);
  } else {
    const dF = DIAS_FREQ[r.frecuencia_pago] ?? 1;
    const inicioMs = new Date(r.fecha_inicio + "T00:00:00").getTime();
    const diff = todayMs - inicioMs;
    const transcurridos = Math.max(0, Math.floor(diff / 86400000));
    hoyEsDiaPago = transcurridos >= 0 && transcurridos % dF === 0 && transcurridos < Number(r.numero_cuotas) * dF;
  }
  const cuotasVencidasPasadas = Math.max(0, cuotasAtrasadas - (hoyEsDiaPago ? 1 : 0));

  let diasAtraso = 0;
  if (cuotasVencidasPasadas > 0) {
    if (esDiario) {
      const fechaISO = agregarDiasHabiles(r.fecha_inicio, Number(r.cuotas_pagadas ?? 0));
      const habilesAtraso = contarDiasHabiles(fechaISO, today);
      diasAtraso = Math.max(0, habilesAtraso - 1);
    } else {
      const dF = DIAS_FREQ[r.frecuencia_pago] ?? 1;
      const fechaCuotaPendiente = new Date(r.fecha_inicio + "T00:00:00");
      fechaCuotaPendiente.setDate(
        fechaCuotaPendiente.getDate() + Number(r.cuotas_pagadas ?? 0) * dF,
      );
      diasAtraso = Math.max(0, Math.floor((todayMs - fechaCuotaPendiente.getTime()) / 86400000));
    }
  }
  const moraMontoCredito = Math.min(Number(r.saldo_pendiente), Number(r.valor_cuota) * cuotasVencidasPasadas);

  return {
    diasAtraso,
    moraMontoCredito,
    cuotasVencidasPasadas,
    cuotasAtrasadas,
    cuotasEsperadas,
  };
}
