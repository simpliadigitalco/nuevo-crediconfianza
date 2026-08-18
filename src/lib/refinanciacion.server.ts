import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { resolveInteresPolicy, validarPlazo } from "./interes.server";

/** Mínimo de cuotas pagadas exigido para refinanciar o prestar más (Removido por requerimiento) */
export const MIN_CUOTAS_REFINANCIAR = 0;

export interface RefinanciarInput {
  cliente_id: string;
  monto_adicional: number;
  interes_porcentaje: number;
  seguro_valor: number;
  frecuencia_pago: "diario" | "semanal" | "quincenal";
  numero_cuotas: number;
  fecha_inicio: string; // YYYY-MM-DD
}

const DIAS: Record<RefinanciarInput["frecuencia_pago"], number> = {
  diario: 1,
  semanal: 7,
  quincenal: 15,
};

const r2 = (n: number) => Math.round(n * 100) / 100;

function generarNumero(): string {
  const d = new Date();
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `CR-${yy}${mm}${dd}-${Math.floor(1000 + Math.random() * 9000)}`;
}

function agregarDiasHabiles(fecha: string, n: number): string {
  const d = new Date(fecha + "T00:00:00");
  let count = 0;
  while (count < n) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0) { // No es Domingo
      count++;
    }
  }
  return d.toISOString().slice(0, 10);
}

async function assertAccess(userId: string, clienteId: string) {
  const { data: roles } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  const isAdmin = (roles ?? []).some((r) => r.role === "admin");

  const { data: cliente, error } = await supabaseAdmin
    .from("clientes")
    .select("id, asesor_id, total_refinanciaciones, permitir_quincenal")
    .eq("id", clienteId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!cliente) throw new Error("Cliente no encontrado");
  if (!isAdmin && cliente.asesor_id !== userId) {
    throw new Error("No tienes permiso sobre este cliente");
  }
  return { cliente, isAdmin };
}

export async function refinanciarCreditoServer(userId: string, input: RefinanciarInput) {
  const { cliente } = await assertAccess(userId, input.cliente_id);

  // Restringir quincenal solo a administradores
  if (input.frecuencia_pago === "quincenal") {
    const { data: roleData } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .eq("role", "admin")
      .maybeSingle();
    if (!roleData) {
      throw new Error("La frecuencia quincenal solo puede ser habilitada por el Administrador");
    }
  }

  // Buscar el crédito padre: activo, o el último cancelado habilitado
  const { data: creditos, error: eC } = await supabaseAdmin
    .from("creditos")
    .select("*")
    .eq("cliente_id", input.cliente_id)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (eC) throw new Error(eC.message);

  const lista = creditos ?? [];
  const activo = lista.find((c) => c.estado === "activo");
  const padre = activo ?? lista.find((c) => c.habilitado_refinanciar);
  if (!padre) throw new Error("No hay crédito previo para refinanciar");

  // VALIDACIÓN DE NEGOCIO: Removido el mínimo de cuotas exigido para refinanciar según requerimiento del cliente.
  const pagadas = Number(padre.cuotas_pagadas ?? 0);

  const tipo: "ampliacion" | "refinanciacion" = activo ? "ampliacion" : "refinanciacion";
  const saldoAnterior = Number(activo?.saldo_pendiente ?? 0);
  const montoAdicional = Number(input.monto_adicional ?? 0);
  if (montoAdicional < 0) throw new Error("Monto adicional inválido");
  if (tipo === "refinanciacion" && montoAdicional <= 0) {
    throw new Error("Debes ingresar un monto a prestar");
  }
  const totalFinanciado = r2(saldoAnterior + montoAdicional);
  if (totalFinanciado <= 0) throw new Error("Monto financiado inválido");

  const cuotas = Number(input.numero_cuotas);
  if (!Number.isFinite(cuotas) || cuotas < 1 || cuotas > 365) {
    throw new Error("Número de cuotas inválido");
  }

  // Interés y restricciones: SIEMPRE resueltos por jerarquía administrada
  // (cliente > asesor > global). El asesor nunca puede fijar tasa, frecuencia
  // ni plazo fuera de lo habilitado por el admin: input.interes_porcentaje se ignora.
  const policy = await resolveInteresPolicy(input.cliente_id);
  const interesPct = policy.interes_default;

  // Validar frecuencia y plazo contra la política del admin (igual que al crear crédito)
  if (!policy.allowed_frequencies.includes(input.frecuencia_pago)) {
    throw new Error("Frecuencia no habilitada por el administrador");
  }
  if (input.frecuencia_pago === "quincenal" && !policy.quincenal_enabled) {
    throw new Error("Frecuencia quincenal no habilitada por el administrador");
  }
  validarPlazo(input.frecuencia_pago, cuotas, policy.plazos);

  const seguro = Number(input.seguro_valor ?? 0);
  const interes_valor = r2(totalFinanciado * (interesPct / 100));
  const total = r2(totalFinanciado + interes_valor + seguro);
  const cuota = r2(total / cuotas);
  const plazo_dias = cuotas * DIAS[input.frecuencia_pago];
  let fechaFinStr = "";
  if (input.frecuencia_pago === "diario") {
    fechaFinStr = agregarDiasHabiles(input.fecha_inicio, cuotas - 1);
  } else {
    const fin = new Date(input.fecha_inicio + "T00:00:00");
    fin.setDate(fin.getDate() + (cuotas - 1) * DIAS[input.frecuencia_pago]);
    fechaFinStr = fin.toISOString().slice(0, 10);
  }

  // 1) Cerrar crédito activo
  if (activo) {
    const { error } = await supabaseAdmin
      .from("creditos")
      .update({
        estado: "refinanciado",
        saldo_pendiente: 0,
        habilitado_refinanciar: false,
        updated_at: new Date().toISOString(),
        updated_by: userId,
      })
      .eq("id", activo.id);
    if (error) throw new Error(error.message);
  }

  // 2) Crear nuevo crédito
  const { data: nuevo, error: eIns } = await supabaseAdmin
    .from("creditos")
    .insert({
      numero_credito: generarNumero(),
      cliente_id: input.cliente_id,
      asesor_id: cliente.asesor_id,
      creado_por_usuario_id: userId,
      created_by: userId,
      updated_by: userId,
      monto_prestado: totalFinanciado,
      interes_porcentaje: interesPct,
      interes_valor,
      seguro_valor: r2(seguro),
      total_a_cobrar: total,
      saldo_pendiente: total,
      valor_cuota: cuota,
      frecuencia_pago: input.frecuencia_pago,
      numero_cuotas: cuotas,
      plazo_dias: input.frecuencia_pago === "diario" ? plazo_dias : null,
      plazo_semanas: input.frecuencia_pago === "semanal" ? cuotas : null,
      fecha_inicio: input.fecha_inicio,
      fecha_fin_estimada: fechaFinStr,
      estado: "activo",
      tipo_credito: tipo,
      credito_padre_id: padre.id,
      cuotas_esperadas: 0,
      cuotas_pagadas: 0,
      total_pagado: 0,
      dias_atraso: 0,
    })
    .select("id")
    .single();
  if (eIns) throw new Error(eIns.message);

  // 3) Auditoría
  const { error: eRef } = await supabaseAdmin.from("refinanciaciones").insert({
    cliente_id: input.cliente_id,
    credito_anterior_id: padre.id,
    nuevo_credito_id: nuevo.id,
    tipo,
    saldo_anterior: saldoAnterior,
    monto_adicional: montoAdicional,
    nuevo_total_financiado: totalFinanciado,
    created_by: userId,
  });
  if (eRef) throw new Error(eRef.message);

  // 4) Contador en cliente
  await supabaseAdmin
    .from("clientes")
    .update({
      total_refinanciaciones: (cliente.total_refinanciaciones ?? 0) + 1,
      updated_at: new Date().toISOString(),
      updated_by: userId,
    })
    .eq("id", input.cliente_id);

  return { ok: true, nuevo_credito_id: nuevo.id, tipo };
}

export async function getHistorialClienteServer(userId: string, clienteId: string) {
  await assertAccess(userId, clienteId);

  const [{ data: creditos }, { data: pagos }, { data: multas }, { data: refis }] = await Promise.all([
    supabaseAdmin
      .from("creditos")
      .select("*")
      .eq("cliente_id", clienteId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabaseAdmin
      .from("pagos")
      .select("*")
      .eq("cliente_id", clienteId)
      .eq("anulado", false)
      .order("fecha_pago", { ascending: false })
      .order("hora_pago", { ascending: false })
      .limit(500),
    supabaseAdmin
      .from("multas")
      .select("*")
      .eq("cliente_id", clienteId)
      .order("fecha_multa", { ascending: false })
      .limit(200),
    supabaseAdmin
      .from("refinanciaciones")
      .select("*")
      .eq("cliente_id", clienteId)
      .order("fecha_operacion", { ascending: false }),
  ]);

  const lst = creditos ?? [];
  // Efectivo realmente desembolsado: monto de créditos "nuevos" + montos adicionales
  // de refinanciaciones/ampliaciones. Evita el doble conteo del saldo anterior que
  // se enrolla dentro del monto_prestado del crédito ampliado.
  const totalPrestadoNuevos = lst
    .filter((c) => c.tipo_credito === "nuevo")
    .reduce((s, c) => s + Number(c.monto_prestado ?? 0), 0);
  const totalAdicionalRefis = (refis ?? []).reduce((s, r) => s + Number(r.monto_adicional ?? 0), 0);
  const totalPrestado = totalPrestadoNuevos + totalAdicionalRefis;
  const totalCobrado = (pagos ?? []).reduce((s, p) => s + Number(p.monto_abono ?? 0), 0);
  const totalMultas = (multas ?? []).reduce((s, m) => s + Number(m.valor_multa ?? 0), 0);
  const totalInteres = lst.reduce((s, c) => s + Number(c.interes_valor ?? 0), 0);

  // ===== Scoring crediticio (0-100) =====
  const cerrados = lst.filter((c) => c.estado === "cancelado" || c.estado === "refinanciado");
  const activo = lst.find((c) => c.estado === "activo");
  const totalCuotasEsperadas = lst.reduce((s, c) => s + Number(c.cuotas_esperadas ?? 0), 0);
  const totalCuotasPagadas = lst.reduce((s, c) => s + Number(c.cuotas_pagadas ?? 0), 0);
  const cumplimiento = totalCuotasEsperadas > 0
    ? Math.min(1, totalCuotasPagadas / totalCuotasEsperadas)
    : (cerrados.length > 0 ? 1 : 0.5);
  const atrasoActual = Number(activo?.dias_atraso ?? 0);
  const penalAtraso = Math.min(40, atrasoActual * 2);
  const penalMultas = Math.min(20, (multas ?? []).length * 4);
  const bonoCerrados = Math.min(20, cerrados.length * 5);
  const scoreRaw = 40 + Math.round(cumplimiento * 40) + bonoCerrados - penalAtraso - penalMultas;
  const score = Math.max(0, Math.min(100, scoreRaw));
  const nivel: "excelente" | "bueno" | "regular" | "malo" =
    score >= 80 ? "excelente" : score >= 60 ? "bueno" : score >= 40 ? "regular" : "malo";

  return {
    resumen: {
      total_creditos: lst.length,
      total_prestado: totalPrestado,
      total_cobrado: totalCobrado,
      total_interes: totalInteres,
      total_multas: totalMultas,
      total_refinanciaciones: (refis ?? []).length,
      creditos_cerrados: cerrados.length,
      cuotas_pagadas: totalCuotasPagadas,
      cuotas_esperadas: totalCuotasEsperadas,
      dias_atraso_actual: atrasoActual,
      score,
      nivel,
    },
    creditos: lst,
    pagos: pagos ?? [],
    multas: multas ?? [],
    refinanciaciones: refis ?? [],
  };
}
