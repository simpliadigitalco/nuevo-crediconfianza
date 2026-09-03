import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  getClientesNuevosServer,
  getClientesRenovadosServer,
  verificarDocumentoServer,
} from "./reportes-clientes.server";

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const rangoSchema = z.object({
  desde: fecha,
  hasta: fecha,
  // El servidor ignora este campo si quien consulta no es admin.
  asesor_id: z.string().uuid().nullish(),
});

export const getClientesNuevos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => rangoSchema.parse(i))
  .handler(async ({ data, context }) => getClientesNuevosServer(context.userId, data));

export const getClientesRenovados = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => rangoSchema.parse(i))
  .handler(async ({ data, context }) => getClientesRenovadosServer(context.userId, data));

export const verificarDocumento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ documento: z.string().trim().max(20) }).parse(i))
  .handler(async ({ data, context }) =>
    verificarDocumentoServer(context.userId, data.documento),
  );
