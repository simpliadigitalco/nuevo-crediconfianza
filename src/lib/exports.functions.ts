import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  exportCarteraData,
  exportCierreCajaData,
  exportClientesData,
  exportPagosData,
} from "./exports.server";

const filtersSchema = z.object({
  asesor_id: z.string().uuid().optional(),
  cliente_id: z.string().uuid().optional(),
  fecha_desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  fecha_hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  estado: z.string().max(40).optional(),
});

export const fetchClientesExport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => filtersSchema.parse(i))
  .handler(async ({ data, context }) => exportClientesData(context.userId, data));

export const fetchCarteraExport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => filtersSchema.parse(i))
  .handler(async ({ data, context }) => exportCarteraData(context.userId, data));

export const fetchPagosExport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => filtersSchema.parse(i))
  .handler(async ({ data, context }) => exportPagosData(context.userId, data));

export const fetchCierreCajaExport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => filtersSchema.parse(i))
  .handler(async ({ data, context }) => exportCierreCajaData(context.userId, data));
