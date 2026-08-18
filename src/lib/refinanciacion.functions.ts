import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  getHistorialClienteServer,
  refinanciarCreditoServer,
} from "./refinanciacion.server";

const refinanciarSchema = z.object({
  cliente_id: z.string().uuid(),
  monto_adicional: z.coerce.number().min(0).max(1_000_000),
  interes_porcentaje: z.coerce.number().min(0).max(100),
  seguro_valor: z.coerce.number().min(0).max(100_000).default(0),
  frecuencia_pago: z.enum(["diario", "semanal", "quincenal"]),
  numero_cuotas: z.coerce.number().int().min(1).max(365),
  fecha_inicio: z.string().min(1),
});

export const refinanciarCredito = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => refinanciarSchema.parse(i))
  .handler(async ({ data, context }) => refinanciarCreditoServer(context.userId, data));

export const getHistorialCliente = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ cliente_id: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }) => getHistorialClienteServer(context.userId, data.cliente_id));
