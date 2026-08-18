import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { crearCreditoServer, registrarPagoServer, modificarCreditoAdminServer, eliminarCreditoAdminServer, modificarPagoAdminServer, reasignarPagoAdminServer, anularPagoAdminServer, eliminarPagoAdminServer } from "./creditos.server";

const crearSchema = z.object({
  cliente_id: z.string().uuid(),
  monto_prestado: z.coerce.number().positive().max(1_000_000),
  interes_porcentaje: z.coerce.number().min(0).max(100),
  seguro_valor: z.coerce.number().min(0).max(100_000).default(0),
  frecuencia_pago: z.enum(["diario", "semanal", "quincenal"]),
  numero_cuotas: z.coerce.number().int().min(1).max(365),
  fecha_inicio: z.string().min(1),
});

export const crearCredito = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => crearSchema.parse(i))
  .handler(async ({ data, context }) => crearCreditoServer(context.userId, data));

const pagoSchema = z.object({
  credito_id: z.string().uuid(),
  monto_abono: z.coerce.number().positive().max(10_000_000),
  metodo_pago: z.enum(["efectivo", "yape", "bcp", "plin"]).default("efectivo"),
  fecha_pago: z.string().min(1),
});

export const registrarPago = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => pagoSchema.parse(i))
  .handler(async ({ data, context }) => registrarPagoServer(context.userId, data));

const modificarSchema = z.object({
  credito_id: z.string().uuid(),
  fecha_inicio: z.string().min(1),
  monto_prestado: z.coerce.number().positive().max(1_000_000),
  interes_porcentaje: z.coerce.number().min(0).max(100),
  valor_cuota: z.coerce.number().positive(),
  numero_cuotas: z.coerce.number().int().min(1).max(365),
  seguro_valor: z.coerce.number().min(0).max(100_000),
  saldo_pendiente: z.coerce.number().min(0),
});

export const modificarCreditoAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => modificarSchema.parse(i))
  .handler(async ({ data, context }) => modificarCreditoAdminServer(context.userId, data));

const eliminarSchema = z.string().uuid();

export const eliminarCreditoAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => eliminarSchema.parse(i))
  .handler(async ({ data, context }) => eliminarCreditoAdminServer(context.userId, data));

const modificarPagoSchema = z.object({
  pago_id: z.string().uuid(),
  monto: z.coerce.number().positive(),
  metodo_pago: z.enum(["efectivo", "yape", "bcp", "plin"]),
  fecha_pago: z.string().min(1),
  motivo: z.string().min(1),
});

export const modificarPagoAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => modificarPagoSchema.parse(i))
  .handler(async ({ data, context }) => modificarPagoAdminServer(context.userId, data));

const reasignarPagoSchema = z.object({
  pago_id: z.string().uuid(),
  nuevo_cliente_id: z.string().uuid(),
  motivo: z.string().min(1),
});

export const reasignarPagoAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => reasignarPagoSchema.parse(i))
  .handler(async ({ data, context }) => reasignarPagoAdminServer(context.userId, data));

const anularPagoSchema = z.object({
  pago_id: z.string().uuid(),
  motivo: z.string().min(1),
});

export const anularPagoAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => anularPagoSchema.parse(i))
  .handler(async ({ data, context }) => anularPagoAdminServer(context.userId, data));

const eliminarPagoSchema = z.object({
  pago_id: z.string().uuid(),
  motivo: z.string().min(1),
});

export const eliminarPagoAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => eliminarPagoSchema.parse(i))
  .handler(async ({ data, context }) => eliminarPagoAdminServer(context.userId, data));
