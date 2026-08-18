import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type FuenteInteres = "cliente" | "asesor" | "global";
export type FrecuenciaPermitida = "diario" | "semanal" | "quincenal";

/** Plazos permitidos por frecuencia.
 *  - diario: RANGO [min, max] — el asesor puede elegir cualquier valor dentro.
 *  - semanal/quincenal: valor FIJO (cuotas).
 */
export interface PlazosPermitidos {
  diario_min: number;
  diario_max: number;
  diario_default: number;
  semanal_cuotas: number;
  quincenal_cuotas: number;
}

export interface InteresPolicy {
  interes_default: number;
  interes_minimo: number;
  interes_maximo: number;
  /** SIEMPRE false. El asesor nunca puede editar interés.
   *  Sólo el administrador define tasas (en global, asesor o override cliente). */
  editable: false;
  fuente: FuenteInteres;
  allowed_frequencies: FrecuenciaPermitida[];
  plazos: PlazosPermitidos;
  quincenal_enabled: boolean;
}

const DEFAULT_PLAZOS: PlazosPermitidos = {
  diario_min: 1,
  diario_max: 24,
  diario_default: 20,
  semanal_cuotas: 4,
  quincenal_cuotas: 2,
};

const intOr = (v: unknown, fallback: number): number => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n <= 365 ? n : fallback;
};

function parseFrequencies(value: unknown, quincenal: boolean): FrecuenciaPermitida[] {
  const raw = Array.isArray(value) ? value : ["diario", "semanal", ...(quincenal ? ["quincenal"] : [])];
  const allowed = raw.filter((x): x is FrecuenciaPermitida =>
    x === "diario" || x === "semanal" || x === "quincenal",
  );
  const uniq = Array.from(new Set(allowed));
  return uniq.length ? uniq : ["diario", "semanal"];
}


/** Resuelve política de interés según jerarquía: cliente > asesor > global.
 *  El asesor NUNCA fija tasas; solo puede operar dentro del rango que el admin
 *  haya definido. Si min === max, el campo es bloqueado. */
export async function resolveInteresPolicy(clienteId: string): Promise<InteresPolicy> {
  const { data: cliente } = await supabaseAdmin
    .from("clientes")
    .select("asesor_id, interes_personalizado, interes_minimo, interes_maximo, permitir_quincenal")
    .eq("id", clienteId)
    .is("deleted_at", null)
    .maybeSingle();

  const { data: global } = await supabaseAdmin
    .from("configuracion_global")
    .select("interes_default, interes_minimo, interes_maximo, plazo_diario_min, plazo_diario_max, plazo_diario_default, semanas_default, quincenal_habilitado")
    .limit(1)
    .maybeSingle();

  const asesorId = cliente?.asesor_id;
  let asesorCfg: {
    interes_default: number | null;
    interes_minimo: number | null;
    interes_maximo: number | null;
    permitir_editar_interes: boolean | null;
    allowed_frequencies?: string[] | null;
    quincenal_enabled?: boolean | null;
    plazo_diario_minimo?: number | null;
    plazo_diario_maximo?: number | null;
    plazo_diario_default?: number | null;
    semanas_default?: number | null;
  } | null = null;
  if (asesorId) {
    const { data } = await (supabaseAdmin as any)
      .from("configuracion_asesor")
      .select("interes_default, interes_minimo, interes_maximo, permitir_editar_interes, allowed_frequencies, quincenal_enabled, plazo_diario_minimo, plazo_diario_maximo, plazo_diario_default, semanas_default")
      .eq("asesor_id", asesorId)
      .maybeSingle();
    asesorCfg = data ?? null;
  }

  // Defaults globales como fallback duro
  const gDef = Number(global?.interes_default ?? 20);
  const gMin = Number(global?.interes_minimo ?? gDef);
  const gMax = Number(global?.interes_maximo ?? gDef);
  const asesorQuincenal = !!asesorCfg?.quincenal_enabled || !!cliente?.permitir_quincenal;
  const globalQuincenal = false;
  const baseFrequencies = parseFrequencies(
    asesorCfg?.allowed_frequencies,
    asesorCfg ? asesorQuincenal : globalQuincenal,
  );
  const allowedFrequencies: FrecuenciaPermitida[] = asesorQuincenal && !baseFrequencies.includes("quincenal")
    ? [...baseFrequencies, "quincenal" as const]
    : baseFrequencies;
  const quincenalEnabled = allowedFrequencies.includes("quincenal");

  // === Plazos: rango diario global, con override por asesor si existe ===
  const gDiarioMin = intOr(global?.plazo_diario_min, DEFAULT_PLAZOS.diario_min);
  const gDiarioMax = intOr(global?.plazo_diario_max, DEFAULT_PLAZOS.diario_max);
  const gDiarioDef = intOr(global?.plazo_diario_default, DEFAULT_PLAZOS.diario_default);
  const gSemanal = intOr(global?.semanas_default, DEFAULT_PLAZOS.semanal_cuotas);

  let diarioMin = gDiarioMin;
  let diarioMax = gDiarioMax;
  let diarioDef = gDiarioDef;
  let semanalCuotas = gSemanal;
  if (asesorCfg) {
    diarioMin = intOr(asesorCfg.plazo_diario_minimo, gDiarioMin);
    diarioMax = intOr(asesorCfg.plazo_diario_maximo, gDiarioMax);
    diarioDef = intOr(asesorCfg.plazo_diario_default, gDiarioDef);
    semanalCuotas = intOr(asesorCfg.semanas_default, gSemanal);
  }
  // Coherencia del rango
  if (diarioMin > diarioMax) [diarioMin, diarioMax] = [diarioMax, diarioMin];
  diarioDef = Math.min(diarioMax, Math.max(diarioMin, diarioDef));

  const plazos: PlazosPermitidos = {
    diario_min: diarioMin,
    diario_max: diarioMax,
    diario_default: diarioDef,
    semanal_cuotas: semanalCuotas,
    quincenal_cuotas: DEFAULT_PLAZOS.quincenal_cuotas,
  };

  // 1) Cliente override (solo admin lo configura)
  if (cliente?.interes_personalizado != null) {
    const v = Number(cliente.interes_personalizado);
    const min = Number(cliente.interes_minimo ?? v);
    const max = Number(cliente.interes_maximo ?? v);
    return {
      interes_default: v,
      interes_minimo: min,
      interes_maximo: max,
      editable: false,
      fuente: "cliente",
      allowed_frequencies: allowedFrequencies,
      plazos,
      quincenal_enabled: quincenalEnabled,
    };
  }

  // 2) Asesor configurado por admin
  if (asesorCfg && asesorCfg.interes_default != null) {
    const v = Number(asesorCfg.interes_default);
    const min = Number(asesorCfg.interes_minimo ?? v);
    const max = Number(asesorCfg.interes_maximo ?? v);
    return {
      interes_default: v,
      interes_minimo: min,
      interes_maximo: max,
      editable: false,
      fuente: "asesor",
      allowed_frequencies: allowedFrequencies,
      plazos,
      quincenal_enabled: quincenalEnabled,
    };
  }

  // 3) Global
  const globalAllowed = parseFrequencies(null, false);
  return {
    interes_default: gDef,
    interes_minimo: gMin,
    interes_maximo: gMax,
    editable: false,
    fuente: "global",
    allowed_frequencies: globalAllowed,
    plazos,
    quincenal_enabled: globalAllowed.includes("quincenal"),
  };
}

/** Valida que el número de cuotas respete la política de plazos del admin
 *  para la frecuencia dada. Lanza error si está fuera de lo autorizado. */
export function validarPlazo(
  frecuencia: FrecuenciaPermitida,
  cuotas: number,
  plazos: PlazosPermitidos,
): void {
  const n = Number(cuotas);
  if (!Number.isInteger(n) || n < 1) throw new Error("Número de cuotas inválido");
  if (frecuencia === "diario") {
    if (n < plazos.diario_min || n > plazos.diario_max) {
      throw new Error(`Plazo fuera del rango autorizado (${plazos.diario_min}–${plazos.diario_max} días).`);
    }
  } else if (frecuencia === "semanal") {
    if (n !== plazos.semanal_cuotas) {
      throw new Error(`Plazo semanal no autorizado (debe ser ${plazos.semanal_cuotas} semanas).`);
    }
  } else if (frecuencia === "quincenal") {
    if (n !== plazos.quincenal_cuotas) {
      throw new Error(`Plazo quincenal no autorizado (debe ser ${plazos.quincenal_cuotas} cuotas).`);
    }
  }
}


/** Lanza error si el porcentaje recibido no respeta la política.
 *  Si no es editable, fuerza al valor por defecto. */
export function validarInteres(pct: number, policy: InteresPolicy): number {
  if (!policy.editable) return policy.interes_default;
  const v = Number(pct);
  if (!Number.isFinite(v)) throw new Error("Interés inválido");
  if (v < policy.interes_minimo - 0.001 || v > policy.interes_maximo + 0.001) {
    throw new Error(
      `Interés fuera de rango permitido (${policy.interes_minimo}% – ${policy.interes_maximo}%).`
    );
  }
  return v;
}
