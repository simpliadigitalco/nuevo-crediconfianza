import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getAsesorPanelServer, getCierreCajaServer } from "./admin-panel.server";

export const getAsesorPanel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ asesor_id: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }) =>
    getAsesorPanelServer(context.userId, data.asesor_id),
  );

export const getCierreCaja = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) =>
    z
      .object({
        asesor_id: z.string().uuid(),
        fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .parse(i),
  )
  .handler(async ({ data, context }) => getCierreCajaServer(context.userId, data));
