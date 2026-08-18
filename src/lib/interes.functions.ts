import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveInteresPolicy } from "./interes.server";

export const getInteresPolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ cliente_id: z.string().uuid() }).parse(i))
  .handler(async ({ data }) => resolveInteresPolicy(data.cliente_id));
