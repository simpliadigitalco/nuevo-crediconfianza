import { supabaseAdmin } from "@/integrations/supabase/client.server";

type AdminAccountInput = {
  nombre_completo: string;
  email: string;
  telefono?: string;
  password?: string;
};

type AdvisorInput = {
  nombre_completo: string;
  email: string;
  telefono?: string;
  password: string;
  activo?: boolean;
};

export type AdvisorFinancialInput = {
  asesor_id: string;
  interes_default: number;
  interes_minimo: number;
  interes_maximo: number;
  allowed_frequencies: ("diario" | "semanal" | "quincenal")[];
  allowed_terms: {
    diario: number[];
    semanal: number[];
    quincenal: number[];
  };
  quincenal_enabled: boolean;
};

async function assertAdmin(userId: string) {
  const { data, error } = await supabaseAdmin
    .from("user_roles")
    .select("id")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) throw new Error("No tienes permisos de administrador");
}

export async function updateAdminAccountServer(userId: string, input: AdminAccountInput) {
  await assertAdmin(userId);

  const telefono = input.telefono?.trim() || null;
  const authPayload: {
    email: string;
    password?: string;
    email_confirm: boolean;
    user_metadata: Record<string, string | null>;
  } = {
    email: input.email,
    email_confirm: true,
    user_metadata: {
      nombre_completo: input.nombre_completo,
      telefono,
      role: "admin",
    },
  };

  if (input.password?.trim()) authPayload.password = input.password;

  const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(userId, authPayload);
  if (authError) throw new Error(authError.message);

  const { error: profileError } = await supabaseAdmin.from("profiles").upsert({
    id: userId,
    nombre_completo: input.nombre_completo,
    email: input.email,
    telefono,
    activo: true,
    updated_at: new Date().toISOString(),
  });
  if (profileError) throw new Error(profileError.message);

  return {
    profile: {
      nombre_completo: input.nombre_completo,
      email: input.email,
      telefono,
    },
  };
}

export async function createAdvisorServer(adminUserId: string, input: AdvisorInput) {
  await assertAdmin(adminUserId);

  const telefono = input.telefono?.trim() || null;
  const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    user_metadata: {
      nombre_completo: input.nombre_completo,
      telefono,
      role: "asesor",
    },
  });

  if (createError) throw new Error(createError.message);
  const userId = created.user?.id;
  if (!userId) throw new Error("No se pudo crear el asesor");

  const { error: profileError } = await supabaseAdmin.from("profiles").upsert({
    id: userId,
    nombre_completo: input.nombre_completo,
    email: input.email,
    telefono,
    activo: input.activo ?? true,
    tiene_cartera_propia: true,
    updated_at: new Date().toISOString(),
  });

  if (profileError) {
    await supabaseAdmin.auth.admin.deleteUser(userId);
    throw new Error(profileError.message);
  }

  await supabaseAdmin.from("user_roles").delete().eq("user_id", userId);
  const { error: roleError } = await supabaseAdmin.from("user_roles").insert({
    user_id: userId,
    role: "asesor",
  });

  if (roleError) {
    await supabaseAdmin.auth.admin.deleteUser(userId);
    throw new Error(roleError.message);
  }

  return {
    advisor: {
      id: userId,
      nombre_completo: input.nombre_completo,
      email: input.email,
      telefono,
    },
  };
}

function normalizeTerms(input: AdvisorFinancialInput["allowed_terms"]) {
  const clean = (arr: number[], fallback: number[]) => {
    const values = Array.from(new Set(arr.map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 365)));
    return values.length ? values : fallback;
  };
  return {
    diario: clean(input.diario, [20, 24]),
    semanal: clean(input.semanal, [4]),
    quincenal: clean(input.quincenal, [2]),
  };
}

export async function getAdvisorFinancialConfigServer(adminUserId: string, asesorId: string) {
  await assertAdmin(adminUserId);

  const [{ data: asesor, error: eAsesor }, { data: cfg }, { data: global }] = await Promise.all([
    supabaseAdmin
      .from("profiles")
      .select("id, nombre_completo, email, activo")
      .eq("id", asesorId)
      .maybeSingle(),
    (supabaseAdmin as any)
      .from("configuracion_asesor")
      .select("asesor_id, interes_default, interes_minimo, interes_maximo, allowed_frequencies, allowed_terms, quincenal_enabled")
      .eq("asesor_id", asesorId)
      .maybeSingle(),
    supabaseAdmin
      .from("configuracion_global")
      .select("interes_default, interes_minimo, interes_maximo, plazo_diario_default, semanas_default, quincenal_habilitado")
      .limit(1)
      .maybeSingle(),
  ]);

  if (eAsesor) throw new Error(eAsesor.message);
  if (!asesor) throw new Error("Asesor no encontrado");

  const quincenal = Boolean(cfg?.quincenal_enabled ?? global?.quincenal_habilitado ?? false);
  const frequencies = Array.isArray(cfg?.allowed_frequencies)
    ? cfg.allowed_frequencies
    : ["diario", "semanal", ...(quincenal ? ["quincenal"] : [])];
  const terms = normalizeTerms(
    (cfg?.allowed_terms as AdvisorFinancialInput["allowed_terms"] | null) ?? {
      diario: [Number(global?.plazo_diario_default ?? 20), 24],
      semanal: [Number(global?.semanas_default ?? 4)],
      quincenal: [2],
    },
  );

  return {
    asesor: {
      id: asesor.id,
      nombre: asesor.nombre_completo,
      email: asesor.email,
      activo: asesor.activo,
    },
    config: {
      asesor_id: asesorId,
      interes_default: Number(cfg?.interes_default ?? global?.interes_default ?? 20),
      interes_minimo: Number(cfg?.interes_minimo ?? cfg?.interes_default ?? global?.interes_minimo ?? global?.interes_default ?? 20),
      interes_maximo: Number(cfg?.interes_maximo ?? cfg?.interes_default ?? global?.interes_maximo ?? global?.interes_default ?? 20),
      allowed_frequencies: frequencies,
      allowed_terms: terms,
      quincenal_enabled: quincenal,
    },
  };
}

export async function saveAdvisorFinancialConfigServer(adminUserId: string, input: AdvisorFinancialInput) {
  await assertAdmin(adminUserId);

  const interesDefault = Number(input.interes_default);
  const interesMin = Number(input.interes_minimo);
  const interesMax = Number(input.interes_maximo);
  if (![interesDefault, interesMin, interesMax].every(Number.isFinite)) throw new Error("Interés inválido");
  if (interesMin < 0 || interesMax > 100 || interesDefault < 0 || interesDefault > 100) {
    throw new Error("El interés debe estar entre 0% y 100%");
  }
  if (interesMin > interesDefault || interesDefault > interesMax) {
    throw new Error("El interés de cartera debe estar entre el mínimo y el máximo");
  }

  const freqs = Array.from(new Set(input.allowed_frequencies)).filter((f) =>
    f === "diario" || f === "semanal" || f === "quincenal",
  );
  if (freqs.length === 0) throw new Error("Selecciona al menos una frecuencia");
  const terms = normalizeTerms(input.allowed_terms);
  for (const f of freqs) {
    if (terms[f].length === 0) throw new Error(`Selecciona plazos para ${f}`);
  }
  const quincenalEnabled = input.quincenal_enabled && freqs.includes("quincenal");

  const { data: before } = await (supabaseAdmin as any)
    .from("configuracion_asesor")
    .select("*")
    .eq("asesor_id", input.asesor_id)
    .maybeSingle();

  const payload = {
    asesor_id: input.asesor_id,
    interes_default: interesDefault,
    interes_minimo: interesMin,
    interes_maximo: interesMax,
    allowed_frequencies: freqs,
    allowed_terms: terms,
    quincenal_enabled: quincenalEnabled,
    permitir_editar_interes: false,
    permitir_editar_plazo: false,
    updated_at: new Date().toISOString(),
  };

  const { data: saved, error } = await (supabaseAdmin as any)
    .from("configuracion_asesor")
    .upsert(payload, { onConflict: "asesor_id" })
    .select("id")
    .single();

  if (error) throw new Error(error.message);

  await supabaseAdmin.from("actividad_auditoria").insert({
    usuario_id: adminUserId,
    entidad: "configuracion_asesor",
    entidad_id: saved?.id ?? null,
    accion: "actualizar_configuracion_financiera_asesor",
    valor_anterior: before ?? null,
    valor_nuevo: payload,
  });

  return { ok: true, config: payload };
}