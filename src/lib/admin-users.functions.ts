import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  createAdvisorServer,
  getAdvisorFinancialConfigServer,
  saveAdvisorFinancialConfigServer,
  updateAdminAccountServer,
} from "./admin-users.server";

const optionalPhone = z
  .string()
  .trim()
  .max(20, "Máximo 20 caracteres")
  .regex(/^[0-9+\-\s()]*$/, "Solo números y +-() permitidos")
  .optional()
  .or(z.literal(""));

const adminAccountSchema = z.object({
  nombre_completo: z.string().trim().min(2, "Nombre muy corto").max(120, "Máximo 120 caracteres"),
  email: z.string().trim().email("Correo inválido").max(255, "Correo muy largo"),
  telefono: optionalPhone,
  password: z.string().min(6, "Mínimo 6 caracteres").max(72, "Máximo 72 caracteres").optional().or(z.literal("")),
});

const advisorSchema = z.object({
  nombre_completo: z.string().trim().min(2, "Nombre muy corto").max(120, "Máximo 120 caracteres"),
  email: z.string().trim().email("Correo inválido").max(255, "Correo muy largo"),
  telefono: optionalPhone,
  password: z.string().min(6, "Mínimo 6 caracteres").max(72, "Máximo 72 caracteres"),
  activo: z.boolean().optional().default(true),
});

const frequencySchema = z.enum(["diario", "semanal", "quincenal"]);
const advisorFinancialSchema = z.object({
  asesor_id: z.string().uuid(),
  interes_default: z.coerce.number().min(0).max(100),
  interes_minimo: z.coerce.number().min(0).max(100),
  interes_maximo: z.coerce.number().min(0).max(100),
  allowed_frequencies: z.array(frequencySchema).min(1).max(3),
  allowed_terms: z.object({
    diario: z.array(z.coerce.number().int().min(1).max(365)).max(10),
    semanal: z.array(z.coerce.number().int().min(1).max(52)).max(10),
    quincenal: z.array(z.coerce.number().int().min(1).max(24)).max(10),
  }),
  quincenal_enabled: z.boolean(),
});

export const updateAdminAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => adminAccountSchema.parse(input))
  .handler(async ({ data, context }) => updateAdminAccountServer(context.userId, data));

export const createAdvisor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => advisorSchema.parse(input))
  .handler(async ({ data, context }) => createAdvisorServer(context.userId, data));

export const getAdvisorFinancialConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ asesor_id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) =>
    getAdvisorFinancialConfigServer(context.userId, data.asesor_id),
  );

export const saveAdvisorFinancialConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => advisorFinancialSchema.parse(input))
  .handler(async ({ data, context }) => saveAdvisorFinancialConfigServer(context.userId, data));