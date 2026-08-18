import { z } from "zod";

export const clienteSchema = z.object({
  codigo_cliente: z.string().trim().min(3, "Código requerido").max(40).optional().or(z.literal("")),
  nombre_completo: z.string().trim().min(2, "Nombre muy corto").max(120),
  telefono: z
    .string()
    .trim()
    .min(6, "Teléfono requerido")
    .max(20)
    .regex(/^[0-9+\-\s()]*$/, "Solo números y +-() permitidos"),
  documento_identidad: z.string().trim().min(4, "Documento requerido").max(20),
  direccion: z.string().trim().min(4, "Dirección requerida").max(255),
  barrio: z.string().trim().max(120).optional().or(z.literal("")),
  observaciones: z.string().trim().max(500).optional().or(z.literal("")),
  permitir_quincenal: z.boolean().optional(),
  asesor_id: z.string().uuid().optional().or(z.literal("")),
});

export type ClienteForm = z.infer<typeof clienteSchema>;

/** Genera un código de cliente legible: CL-AAMMDD-XXXX */
export function generarCodigoCliente(): string {
  const d = new Date();
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const rnd = Math.floor(1000 + Math.random() * 9000);
  return `CL-${yy}${mm}${dd}-${rnd}`;
}

/** Limpia strings vacíos a null para insertar en DB */
export function limpiar<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === "" || v === undefined) out[k] = null;
    else out[k] = v;
  }
  return out as T;
}
