import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  desactivarAsesorServer,
  reasignarClienteServer,
  transferCarteraServer,
} from "./admin-cartera.server";

const uuid = z.string().uuid("ID inválido");
const motivo = z.string().trim().max(500).optional().or(z.literal(""));

const transferSchema = z.object({
  asesor_origen_id: uuid,
  asesor_destino_id: uuid,
  motivo,
});

const reasignSchema = z.object({
  cliente_id: uuid,
  asesor_nuevo_id: uuid,
  motivo,
});

const desactivarSchema = z.object({
  asesor_id: uuid,
  asesor_destino_id: uuid,
  motivo,
});

export const transferCartera = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => transferSchema.parse(i))
  .handler(async ({ data, context }) => transferCarteraServer(context.userId, data));

export const reasignarCliente = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => reasignSchema.parse(i))
  .handler(async ({ data, context }) => reasignarClienteServer(context.userId, data));

export const desactivarAsesor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => desactivarSchema.parse(i))
  .handler(async ({ data, context }) => desactivarAsesorServer(context.userId, data));
